import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { cardStatus, type CardStatus, type CharacterView, type Drawing, type Marker, type RoomState, type TokenView, type TraceView } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { assetUrl } from '../../services/config';
import { BallTrail } from './BallTrail';
import { FieldMarkings } from './FieldMarkings';
import type { Tool, ToolOptions } from './tools';

const MARGIN = 6; // metros alrededor del campo
const BALL_IMAGE = '/pelota.png';
const DRAG_THRESHOLD = 5; // píxeles: un clic no mueve la ficha
const MIN_K = 0.4;
const MAX_K = 8;
const TRACE_FLUSH_MS = 40; // envío de trazos en lotes
const TRACE_STEP_M = 0.25; // distancia mínima entre puntos de un trazo

/** Clave de la pelota dentro de una selección conjunta. */
export const BALL_KEY = 'ball';

export interface Camera {
  x: number;
  y: number;
  k: number;
}

export interface FieldHandle {
  zoom: (factor: number) => void;
  fit: () => void;
  reset: () => void;
}

interface Props {
  state: RoomState;
  room: RoomApi;
  tool: Tool;
  options: ToolOptions;
  selectedCharacterId: string | null;
  onSelect: (characterId: string | null) => void;
  placing: string | null;
  onPlaced: () => void;
  canMoveToken: (c: CharacterView | undefined) => boolean;
  canMoveBall: boolean;
  canTraces: boolean;
  /** Selección conjunta: ids de fichas y/o 'ball'. */
  group: string[];
  onGroup: (g: string[]) => void;
  /** Modo selección múltiple (para pantallas táctiles, sin Shift). */
  multi: boolean;
  canMarkers: boolean;
  canDraw: boolean;
  isDM: boolean;
  showNames: boolean;
  handleRef: Ref<FieldHandle>;
  onCamera?: (c: Camera) => void;
}

type Drag =
  | { kind: 'token'; id: string; sx: number; sy: number; started: boolean; granted: boolean; pending: boolean }
  | { kind: 'ball'; sx: number; sy: number; started: boolean }
  | { kind: 'marker'; id: string; sx: number; sy: number; started: boolean; x: number; y: number }
  | { kind: 'pan'; sx: number; sy: number; cx: number; cy: number; started: boolean }
  | { kind: 'draw'; points: [number, number][] }
  | { kind: 'trace'; id: string; last: [number, number]; buf: [number, number][]; flushed: number; count: number }
  | {
      kind: 'group';
      sx: number;
      sy: number;
      fx: number;
      fy: number;
      started: boolean;
      pending: boolean;
      failed: boolean;
      items: { key: string; x0: number; y0: number }[];
      clickKey: string;
    };

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function Field(p: Props) {
  const { state, room, tool, options } = p;
  const f = state.board.fieldSettings;
  const L = f.length;
  const W = f.width;
  const toast = useToast();
  const svgRef = useRef<SVGSVGElement>(null);
  const base = f.visualScale;
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, k: base });
  const camRef = useRef(cam);
  camRef.current = cam;
  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Drawing | null>(null);
  // Si /pelota.png no existe o no carga, se dibuja la pelota por defecto.
  const [ballImgOk, setBallImgOk] = useState(true);
  const [markerDrag, setMarkerDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const sendFrame = useRef<number | null>(null);
  /** Última posición pendiente por elemento (ficha o pelota): se envía como máximo una vez por fotograma. */
  const pendingSend = useRef(new Map<string, { ev: 'token:move' | 'ball:move'; payload: Record<string, unknown> }>());
  const lastFlush = useRef(0);

  const vb = { x: -MARGIN, y: -MARGIN, w: L + MARGIN * 2, h: W + MARGIN * 2 };

  // Cambiar la escala visual del campo reinicia la cámara (no toca posiciones).
  useEffect(() => {
    setCam({ x: 0, y: 0, k: base });
  }, [base, L, W]);
  useEffect(() => {
    p.onCamera?.(cam);
  }, [cam]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomAt = useCallback(
    (factor: number, vx?: number, vy?: number) => {
      setCam((c) => {
        const k = Math.min(MAX_K, Math.max(MIN_K, c.k * factor));
        const px = vx ?? vb.x + vb.w / 2;
        const py = vy ?? vb.y + vb.h / 2;
        // Mantener fijo el punto bajo el cursor (en unidades del viewBox).
        const f2 = k / c.k;
        const ox = vb.x + vb.w / 2;
        const oy = vb.y + vb.h / 2;
        return { k, x: (px - ox) * (1 - f2) + c.x * f2, y: (py - oy) * (1 - f2) + c.y * f2 };
      });
    },
    [vb.x, vb.y, vb.w, vb.h],
  );

  useImperativeHandle(p.handleRef, () => ({
    zoom: (factor) => zoomAt(factor),
    fit: () => setCam({ x: 0, y: 0, k: 1 }),
    reset: () => setCam({ x: 0, y: 0, k: base }),
  }));

  /** Pantalla → coordenadas del viewBox. */
  const toView = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const r = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: r.x, y: r.y };
  }, []);

  /** Pantalla → coordenadas normalizadas del campo (0–1). */
  const toField = useCallback(
    (clientX: number, clientY: number) => {
      const v = toView(clientX, clientY);
      const c = camRef.current;
      const ox = vb.x + vb.w / 2;
      const oy = vb.y + vb.h / 2;
      const mx = (v.x - ox - c.x) / c.k + ox;
      const my = (v.y - oy - c.y) / c.k + oy;
      return { x: clamp01(mx / L), y: clamp01(my / W), rawX: mx / L, rawY: my / W };
    },
    [toView, L, W, vb.x, vb.y, vb.w, vb.h],
  );

  const characters = useMemo(() => new Map(state.characters.map((c) => [c.id, c])), [state.characters]);
  const names = useMemo(() => new Map(state.participants.map((x) => [x.id, x.displayName])), [state.participants]);
  const myId = state.me.participantId;

  // Zoom con la rueda (listener no pasivo para evitar el scroll de la página).
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      const v = toView(e.clientX, e.clientY);
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, v.x, v.y);
    };
    svg.addEventListener('wheel', h, { passive: false });
    return () => svg.removeEventListener('wheel', h);
  }, [toView, zoomAt]);

  /**
   * Envía la posición más reciente de cada elemento como máximo una vez por fotograma.
   * Con varios elementos (movimiento conjunto) baja a ~30 Hz para no saturar el servidor.
   */
  const streamMove = (ev: 'token:move' | 'ball:move', payload: Record<string, unknown>) => {
    pendingSend.current.set(ev === 'ball:move' ? BALL_KEY : String(payload.tokenId), { ev, payload });
    if (sendFrame.current !== null) return;
    const tick = () => {
      const q = pendingSend.current;
      if (q.size > 1 && performance.now() - lastFlush.current < 30) {
        sendFrame.current = requestAnimationFrame(tick);
        return;
      }
      sendFrame.current = null;
      lastFlush.current = performance.now();
      const many = q.size > 1;
      q.forEach((m) => room.stream(m.ev, m.payload, many));
      q.clear();
    };
    sendFrame.current = requestAnimationFrame(tick);
  };
  useEffect(
    () => () => {
      if (sendFrame.current !== null) cancelAnimationFrame(sendFrame.current);
    },
    [],
  );

  /* ---------- Trazos temporales (clic derecho) ---------- */
  const traceTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const flushTrace = (d: Extract<Drag, { kind: 'trace' }>) => {
    if (!d.buf.length) return;
    const pts = d.buf.splice(0, 60);
    room.drawTrace(d.id, options.color, pts, myId);
    d.flushed += pts.length;
  };
  const stopTraceTimer = () => {
    if (traceTimer.current) clearInterval(traceTimer.current);
    traceTimer.current = null;
  };
  useEffect(() => stopTraceTimer, []);

  /* ---------- Selección conjunta ---------- */
  const groupSet = useMemo(() => new Set(p.group), [p.group]);
  const canGroup = (key: string) => {
    if (key === BALL_KEY) return p.canMoveBall;
    const t = state.tokens.find((x) => x.id === key);
    return p.canMoveToken(t ? characters.get(t.characterId) : undefined);
  };
  const toggleGroup = (key: string) => {
    if (groupSet.has(key)) return p.onGroup(p.group.filter((k) => k !== key));
    if (!canGroup(key)) return toast(key === BALL_KEY ? 'El DM no habilitó mover la pelota.' : 'Solo podés seleccionar tus propias fichas.', 'error');
    p.onGroup([...p.group, key]);
  };
  const posOf = (key: string) => {
    if (key === BALL_KEY) return state.board.ball;
    return state.tokens.find((t) => t.id === key);
  };


  /* ---------- Eventos de puntero ---------- */

  function onPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    // Clic derecho: trazo temporal (no mueve fichas ni abre el menú del navegador).
    if (e.button === 2) {
      e.preventDefault();
      if (drag.current) return;
      if (!p.canTraces) return toast('El DM no habilitó los trazos temporales.', 'error');
      const pos = toField(e.clientX, e.clientY);
      svgRef.current!.setPointerCapture(e.pointerId);
      const d: Extract<Drag, { kind: 'trace' }> = { kind: 'trace', id: `${myId}:${newTraceId()}`, last: [pos.x, pos.y], buf: [[pos.x, pos.y]], flushed: 0, count: 1 };
      drag.current = d;
      flushTrace(d);
      stopTraceTimer();
      traceTimer.current = setInterval(() => flushTrace(d), TRACE_FLUSH_MS);
      return;
    }
    if (e.button !== 0 && e.button !== 1) return;
    const target = e.target as Element;
    const el = target.closest('[data-kind]') as SVGElement | null;
    const kind = el?.dataset.kind;
    const id = el?.dataset.id;
    const pos = toField(e.clientX, e.clientY);
    svgRef.current!.setPointerCapture(e.pointerId);

    // Botón central o herramienta mano: desplazar la vista.
    if (e.button === 1 || tool === 'pan') {
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, started: false };
      return;
    }

    if (p.placing) {
      const c = characters.get(p.placing);
      p.onPlaced();
      if (c) void room.send('token:place', { characterId: c.id, x: pos.x, y: pos.y }).then((r) => !r.ok && toast(r.error, 'error'));
      return;
    }

    if (tool === 'erase') {
      if (kind === 'drawing' && id) void room.send('drawing:remove', { drawingId: id }).then((r) => !r.ok && toast(r.error, 'error'));
      else if (kind === 'marker' && id) void room.send('marker:remove', { markerId: id }).then((r) => !r.ok && toast(r.error, 'error'));
      return;
    }

    if (tool === 'marker') {
      if (!p.canMarkers) return toast('El DM no habilitó los marcadores.', 'error');
      void room
        .send('marker:add', { kind: options.markerKind, x: pos.x, y: pos.y, label: options.markerLabel, color: options.color })
        .then((r) => !r.ok && toast(r.error, 'error'));
      return;
    }

    if (tool === 'line' || tool === 'arrow' || tool === 'path' || tool === 'area') {
      if (!p.canDraw) return toast('El DM no habilitó las herramientas de dibujo.', 'error');
      drag.current = { kind: 'draw', points: [[pos.x, pos.y]] };
      setPreview({ id: 'preview', kind: tool, points: [[pos.x, pos.y], [pos.x, pos.y]], color: options.color, width: options.width, authorId: myId });
      return;
    }

    // Herramienta seleccionar
    const key = kind === 'ball' ? BALL_KEY : kind === 'token' ? id : undefined;
    if (key && (e.shiftKey || p.multi)) {
      // Shift+clic (o modo selección múltiple): agrega o quita de la selección conjunta. No mueve.
      drag.current = null;
      toggleGroup(key);
      return;
    }
    if (key && groupSet.has(key) && p.group.length > 1) {
      const items = p.group
        .map((k) => {
          const it = posOf(k);
          return it ? { key: k, x0: it.x, y0: it.y } : null;
        })
        .filter((x): x is { key: string; x0: number; y0: number } => !!x);
      drag.current = { kind: 'group', sx: e.clientX, sy: e.clientY, fx: pos.x, fy: pos.y, started: false, pending: false, failed: false, items, clickKey: key };
      return;
    }
    if (kind === 'token' && id) {
      drag.current = { kind: 'token', id, sx: e.clientX, sy: e.clientY, started: false, granted: false, pending: false };
      return;
    }
    if (kind === 'ball') {
      drag.current = { kind: 'ball', sx: e.clientX, sy: e.clientY, started: false };
      return;
    }
    if (kind === 'marker' && id) {
      const m = state.board.markers.find((x) => x.id === id);
      if (m) drag.current = { kind: 'marker', id, sx: e.clientX, sy: e.clientY, started: false, x: m.x, y: m.y };
      return;
    }
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, started: false };
  }

  function onPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'trace') {
      const pos = toField(e.clientX, e.clientY);
      if (Math.hypot((pos.x - d.last[0]) * L, (pos.y - d.last[1]) * W) < TRACE_STEP_M || d.count >= 1400) return;
      d.last = [pos.x, pos.y];
      d.buf.push([pos.x, pos.y]);
      d.count++;
      if (d.buf.length >= 60) flushTrace(d);
      return;
    }
    if (d.kind === 'group') {
      const moved = Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > DRAG_THRESHOLD;
      if (!d.started) {
        if (!moved) return;
        d.started = true;
        // Pedir el bloqueo de cada ficha; el servidor valida cada una por separado.
        const tokens = d.items.filter((i) => i.key !== BALL_KEY);
        if (d.items.some((i) => !canGroup(i.key))) {
          toast('La selección incluye elementos que no podés mover.', 'error');
          drag.current = null;
          return;
        }
        d.pending = true;
        void Promise.all(tokens.map((i) => room.grab(i.key))).then((rs) => {
          d.pending = false;
          const bad = rs.find((r) => !r.ok);
          if (bad) {
            d.failed = true;
            toast(bad.error ?? 'No se pudo mover la selección.', 'error');
          }
        });
      }
      if (d.failed) return;
      const pos = toField(e.clientX, e.clientY);
      // Mismo desplazamiento para todos, limitado para que nadie salga del campo.
      const xs = d.items.map((i) => i.x0);
      const ys = d.items.map((i) => i.y0);
      const dx = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), pos.rawX - d.fx));
      const dy = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), pos.rawY - d.fy));
      const next = new Map(d.items.map((i) => [i.key, { x: i.x0 + dx, y: i.y0 + dy }]));
      const ball = next.get(BALL_KEY);
      room.patch((s) => ({
        ...s,
        tokens: s.tokens.map((t) => (next.has(t.id) ? { ...t, ...next.get(t.id)! } : t)),
        board: ball ? { ...s.board, ball: { ...s.board.ball, ...ball } } : s.board,
      }));
      if (!d.pending) next.forEach((v, k) => (k === BALL_KEY ? streamMove('ball:move', v) : streamMove('token:move', { tokenId: k, ...v })));
      return;
    }
    if (d.kind === 'draw') {
      const pos = toField(e.clientX, e.clientY);
      const last = d.points[d.points.length - 1];
      if (tool === 'path') {
        if (Math.hypot((pos.x - last[0]) * L, (pos.y - last[1]) * W) > 0.6 && d.points.length < 390) d.points.push([pos.x, pos.y]);
        setPreview((pv) => pv && { ...pv, points: [...d.points, [pos.x, pos.y]] });
      } else {
        setPreview((pv) => pv && { ...pv, points: [d.points[0], [pos.x, pos.y]] });
      }
      return;
    }
    const moved = Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > DRAG_THRESHOLD;
    if (d.kind === 'pan') {
      if (!d.started && !moved) return;
      d.started = true;
      const ctm = svgRef.current!.getScreenCTM()!;
      setCam((c) => ({ ...c, x: d.cx + (e.clientX - d.sx) / ctm.a, y: d.cy + (e.clientY - d.sy) / ctm.d }));
      return;
    }
    if (!d.started) {
      if (!moved) return;
      d.started = true;
      if (d.kind === 'token') {
        const t = state.tokens.find((x) => x.id === d.id);
        const c = t ? characters.get(t.characterId) : undefined;
        if (!p.canMoveToken(c)) {
          toast('No tienes permiso para mover esta ficha.', 'error');
          drag.current = null;
          return;
        }
        d.pending = true;
        void room.grab(d.id).then((r) => {
          d.pending = false;
          if (r.ok) d.granted = true;
          else {
            toast(r.error ?? 'No se pudo mover la ficha.', 'error');
            if (drag.current === d) drag.current = null;
          }
        });
      }
      if (d.kind === 'ball' && !p.canMoveBall) {
        toast('El DM no habilitó mover la pelota.', 'error');
        drag.current = null;
        return;
      }
      if (d.kind === 'marker' && !p.canMarkers) {
        toast('El DM no habilitó los marcadores.', 'error');
        drag.current = null;
        return;
      }
    }
    const pos = toField(e.clientX, e.clientY);
    if (d.kind === 'token') {
      room.patch((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === d.id ? { ...t, x: pos.x, y: pos.y } : t)) }));
      if (d.granted) streamMove('token:move', { tokenId: d.id, x: pos.x, y: pos.y });
    } else if (d.kind === 'ball') {
      room.patch((s) => ({ ...s, board: { ...s.board, ball: { ...s.board.ball, x: pos.x, y: pos.y } } }));
      streamMove('ball:move', { x: pos.x, y: pos.y });
    } else if (d.kind === 'marker') {
      d.x = pos.x;
      d.y = pos.y;
      setMarkerDrag({ id: d.id, x: pos.x, y: pos.y });
    }
  }

  async function onPointerUp(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'trace') {
      stopTraceTimer();
      flushTrace(d);
      room.endTrace(d.id);
      return;
    }
    if (d.kind === 'group') {
      if (!d.started) {
        // Clic simple sobre un elemento de la selección: igual que antes, selecciona la ficha.
        const t = state.tokens.find((x) => x.id === d.clickKey);
        if (t) p.onSelect(t.characterId);
        return;
      }
      for (let i = 0; i < 40 && d.pending; i++) await new Promise((r) => setTimeout(r, 25));
      const pos = toField(e.clientX, e.clientY);
      const xs = d.items.map((i) => i.x0);
      const ys = d.items.map((i) => i.y0);
      const dx = d.failed ? 0 : Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), pos.rawX - d.fx));
      const dy = d.failed ? 0 : Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), pos.rawY - d.fy));
      const rs = await Promise.all(
        d.items.map((i) =>
          i.key === BALL_KEY
            ? d.failed
              ? Promise.resolve({ ok: true } as const)
              : room.send('ball:drop', { x: i.x0 + dx, y: i.y0 + dy })
            : room.send('token:drop', { tokenId: i.key, x: i.x0 + dx, y: i.y0 + dy }),
        ),
      );
      const bad = rs.find((r) => !r.ok);
      if (bad || d.failed) {
        if (bad && !bad.ok) toast(bad.error, 'error');
        room.resync();
      }
      return;
    }
    if (d.kind === 'draw') {
      setPreview(null);
      const pos = toField(e.clientX, e.clientY);
      let pts: [number, number][] = tool === 'path' ? [...d.points, [pos.x, pos.y]] : [d.points[0], [pos.x, pos.y]];
      const span = Math.hypot((pts[pts.length - 1][0] - pts[0][0]) * L, (pts[pts.length - 1][1] - pts[0][1]) * W);
      if (span < 0.8 && pts.length < 4) return;
      if (tool === 'area') {
        const [[x1, y1], [x2, y2]] = pts;
        pts = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
      }
      const r = await room.send('drawing:add', { kind: tool, points: pts, color: options.color, width: options.width });
      if (!r.ok) toast(r.error, 'error');
      return;
    }
    if (d.kind === 'pan') {
      if (!d.started && tool === 'select') p.onSelect(null);
      return;
    }
    if (!d.started) {
      // Un clic sin arrastre solo selecciona: nunca mueve.
      if (d.kind === 'token') {
        const t = state.tokens.find((x) => x.id === d.id);
        if (t) p.onSelect(t.characterId);
      }
      return;
    }
    const pos = toField(e.clientX, e.clientY);
    if (d.kind === 'token') {
      // Esperar a que el servidor conceda el bloqueo si aún no respondió.
      for (let i = 0; i < 40 && d.pending; i++) await new Promise((r) => setTimeout(r, 25));
      if (!d.granted) return room.resync();
      const r = await room.send('token:drop', { tokenId: d.id, x: pos.x, y: pos.y });
      if (!r.ok) {
        toast(r.error, 'error');
        room.resync();
      }
    } else if (d.kind === 'ball') {
      const r = await room.send('ball:drop', { x: pos.x, y: pos.y });
      if (!r.ok) {
        toast(r.error, 'error');
        room.resync();
      }
    } else if (d.kind === 'marker') {
      setMarkerDrag(null);
      const r = await room.send('marker:update', { markerId: d.id, x: pos.x, y: pos.y });
      if (!r.ok) toast(r.error, 'error');
    }
  }

  const cursor = p.placing ? 'copy' : tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : tool === 'erase' ? 'not-allowed' : 'crosshair';
  const ox = vb.x + vb.w / 2;
  const oy = vb.y + vb.h / 2;
  const camTransform = `translate(${cam.x + ox - ox * cam.k} ${cam.y + oy - oy * cam.k}) scale(${cam.k})`;

  return (
    <svg
      ref={svgRef}
      className={`field-svg tool-${tool} ${p.placing ? 'placing' : ''}`}
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
      preserveAspectRatio="xMidYMid meet"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        setPreview(null);
        if (d?.kind === 'trace') {
          stopTraceTimer();
          room.endTrace(d.id);
        }
      }}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label="Campo de fútbol"
    >
      <defs>
        <radialGradient id="ballShade" cx="35%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#c9d2e0" />
        </radialGradient>
        <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.35" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g transform={camTransform}>
        <FieldMarkings f={f} />
        <g className="layer-drawings">
          {state.board.drawings.map((d) => (
            <DrawingShape key={d.id} d={d} L={L} W={W} erasable={tool === 'erase'} />
          ))}
          {preview && <DrawingShape d={preview} L={L} W={W} erasable={false} />}
        </g>
        <g className="layer-markers">
          {state.board.markers.map((m) => (
            <MarkerShape key={m.id} m={markerDrag?.id === m.id ? { ...m, x: markerDrag.x, y: markerDrag.y } : m} L={L} W={W} scale={f.tokenRadius} />
          ))}
        </g>
        <g className="layer-traces" pointerEvents="none">
          {room.traces.map((t) => (
            <TraceShape key={t.id} t={t} L={L} W={W} />
          ))}
        </g>
        {state.board.ball.visible && <BallTrail x={state.board.ball.x * L} y={state.board.ball.y * W} />}
        <g className="layer-tokens">
          {state.tokens.map((t) => (
            <TokenShape
              key={t.id}
              t={t}
              c={characters.get(t.characterId)}
              L={L}
              W={W}
              r={f.tokenRadius * t.size}
              selected={characters.get(t.characterId)?.id === p.selectedCharacterId}
              grouped={groupSet.has(t.id)}
              cards={cardStatus(state.sanctions, t.characterId)}
              mine={characters.get(t.characterId)?.ownerParticipantId === myId}
              owner={names.get(characters.get(t.characterId)?.ownerParticipantId ?? '') ?? 'Sin dueño'}
              lockedBy={state.locks[t.id] && state.locks[t.id] !== myId ? names.get(state.locks[t.id]) ?? '…' : null}
              showName={p.showNames}
            />
          ))}
        </g>
        {state.board.ball.visible && (
          <g className={`ball ${groupSet.has(BALL_KEY) ? 'grouped' : ''}`} data-kind="ball" transform={`translate(${state.board.ball.x * L} ${state.board.ball.y * W})`}>
            {groupSet.has(BALL_KEY) && <circle r={1.65} fill="none" stroke="#39d98a" strokeWidth={0.18} strokeDasharray="0.5 0.3" className="group-ring" />}
            {ballImgOk ? (
              // Imagen de la pelota: client/public/pelota.png (cuadrada, fondo transparente).
              <image href={BALL_IMAGE} x={-1.2} y={-1.2} width={2.4} height={2.4} preserveAspectRatio="xMidYMid meet" onError={() => setBallImgOk(false)} />
            ) : (
              <>
                <circle r={0.75} fill="url(#ballShade)" stroke="#0b0d12" strokeWidth={0.12} />
                <path d="M0 -0.32 L0.3 -0.1 L0.19 0.26 L-0.19 0.26 L-0.3 -0.1 Z" fill="#0b0d12" />
              </>
            )}
            <title>Pelota</title>
          </g>
        )}
      </g>
    </svg>
  );
}

/* ---------- Formas ---------- */

function newTraceId() {
  return (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 36);
}

/** Tarjetita junto a la ficha (arriba a la derecha). Escala con la ficha y no captura clics. */
function CardBadge({ r, cards }: { r: number; cards: CardStatus }) {
  const h = Math.max(0.9, r * 0.62);
  const w = h * 0.7;
  const x = r * 0.55;
  const y = -r * 1.15;
  const red = !!cards.red;
  return (
    <g className="card-badge" pointerEvents="none" transform={`translate(${x} ${y}) rotate(12)`}>
      {/* Doble amarilla: se ve la amarilla detrás de la roja */}
      {cards.red === 'SECOND_YELLOW' && <rect x={-w * 0.35} y={h * 0.05} width={w} height={h} rx={h * 0.08} fill="#ffd400" stroke="#07080b" strokeWidth={0.08} transform="rotate(-14)" />}
      <rect width={w} height={h} rx={h * 0.08} fill={red ? '#ff2b3d' : '#ffd400'} stroke="#07080b" strokeWidth={0.1} />
    </g>
  );
}

function TraceShape({ t, L, W }: { t: TraceView; L: number; W: number }) {
  if (!t.points.length) return null;
  const pts = t.points.map(([x, y]) => `${x * L},${y * W}`).join(' ');
  if (t.points.length === 1) return <circle className="trace" cx={t.points[0][0] * L} cy={t.points[0][1] * W} r={0.3} fill={t.color} />;
  return <polyline className="trace" points={pts} stroke={t.color} strokeWidth={0.38} fill="none" strokeLinecap="round" strokeLinejoin="round" filter="url(#glow)" />;
}

function initials(c?: CharacterView) {
  if (!c) return '?';
  return `${c.name[0] ?? ''}${c.surname[0] ?? ''}`.toUpperCase() || '?';
}

function TokenShape(props: {
  t: TokenView;
  c: CharacterView | undefined;
  L: number;
  W: number;
  r: number;
  selected: boolean;
  grouped: boolean;
  cards: CardStatus;
  mine: boolean;
  owner: string;
  lockedBy: string | null;
  showName: boolean;
}) {
  const { t, c, L, W, r, selected, mine } = props;
  const clip = `clip-${t.id}`;
  const img = assetUrl(c?.avatarUrl);
  const ring = selected ? '#ffcc00' : mine ? '#5cc8ff' : '#1f8bff';
  return (
    <g className={`token ${selected ? 'selected' : ''}`} data-kind="token" data-id={t.id} transform={`translate(${t.x * L} ${t.y * W})`}>
      <title>{`${c ? `${c.name} ${c.surname}` : 'Personaje'} · ${props.owner}`}</title>
      {props.grouped && <circle r={r + 0.95} fill="none" stroke="#39d98a" strokeWidth={0.18} strokeDasharray="0.5 0.3" className="group-ring" />}
      {selected && <circle r={r + 0.55} fill="none" stroke="#ffcc00" strokeWidth={0.18} strokeDasharray="0.6 0.35" className="sel-ring" />}
      <circle r={r} fill="#0d0f14" />
      <clipPath id={clip}>
        <circle r={r - 0.12} />
      </clipPath>
      {img ? (
        <image href={img} x={-r} y={-r} width={r * 2} height={r * 2} clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMid slice" />
      ) : (
        <text className="token-initials" y={r * 0.36} fontSize={r * 0.95} textAnchor="middle">
          {initials(c)}
        </text>
      )}
      <circle r={r} fill="none" stroke={ring} strokeWidth={selected ? 0.32 : 0.22} filter={selected ? 'url(#glow)' : undefined} />
      {(props.cards.yellows > 0 || props.cards.red) && <CardBadge r={r} cards={props.cards} />}
      {props.lockedBy && <circle r={r + 0.3} fill="none" stroke="#ff4d5e" strokeWidth={0.14} strokeDasharray="0.4 0.3" />}
      {props.showName && c && (
        <g className="token-label" transform={`translate(0 ${r + 1.05})`}>
          <text fontSize={Math.max(1.15, r * 0.5)} textAnchor="middle">
            {c.name} {c.surname}
          </text>
        </g>
      )}
    </g>
  );
}

function MarkerShape({ m, L, W, scale }: { m: Marker; L: number; W: number; scale: number }) {
  const s = scale * 0.7;
  const shape = (() => {
    switch (m.kind) {
      case 'zona':
        return <circle r={m.radius} fill={m.color} fillOpacity={0.16} stroke={m.color} strokeWidth={0.16} strokeDasharray="0.7 0.4" />;
      case 'objetivo':
        return (
          <g stroke={m.color} strokeWidth={0.18} fill="none">
            <circle r={s} />
            <circle r={s * 0.45} />
            <line x1={-s * 1.4} x2={s * 1.4} />
            <line y1={-s * 1.4} y2={s * 1.4} />
          </g>
        );
      case 'referencia':
        return <rect x={-s * 0.7} y={-s * 0.7} width={s * 1.4} height={s * 1.4} transform="rotate(45)" fill={m.color} fillOpacity={0.85} stroke="#07080b" strokeWidth={0.1} />;
      case 'importante':
        return <path d={`M0 ${-s * 1.2} L${s * 1.05} ${s * 0.75} L${-s * 1.05} ${s * 0.75} Z`} fill={m.color} stroke="#07080b" strokeWidth={0.1} />;
      default:
        return (
          <g>
            <path d={`M0 0 L${-s * 0.6} ${-s * 1.1} A ${s * 0.7} ${s * 0.7} 0 1 1 ${s * 0.6} ${-s * 1.1} Z`} fill={m.color} stroke="#07080b" strokeWidth={0.1} />
            <circle cy={-s * 1.45} r={s * 0.28} fill="#07080b" />
          </g>
        );
    }
  })();
  return (
    <g className="marker" data-kind="marker" data-id={m.id} transform={`translate(${m.x * L} ${m.y * W})`}>
      {shape}
      {m.label && (
        <text className="marker-label" y={m.kind === 'zona' ? -m.radius - 0.4 : -s * 2.1} fontSize={1} textAnchor="middle">
          {m.label}
        </text>
      )}
    </g>
  );
}

function arrowHead(x1: number, y1: number, x2: number, y2: number, size: number) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const p1 = [x2 - size * Math.cos(a - 0.45), y2 - size * Math.sin(a - 0.45)];
  const p2 = [x2 - size * Math.cos(a + 0.45), y2 - size * Math.sin(a + 0.45)];
  return `${x2},${y2} ${p1[0]},${p1[1]} ${p2[0]},${p2[1]}`;
}

function DrawingShape({ d, L, W, erasable }: { d: Drawing; L: number; W: number; erasable: boolean }) {
  const pts = d.points.map(([x, y]) => [x * L, y * W] as [number, number]);
  const common = { stroke: d.color, strokeWidth: d.width, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const head = Math.max(1.2, d.width * 4);
  const [a, b] = [pts[pts.length - 2] ?? pts[0], pts[pts.length - 1]];
  return (
    <g className={`drawing ${erasable ? 'erasable' : ''}`} data-kind="drawing" data-id={d.id}>
      {/* Trazo ancho e invisible para facilitar el clic al borrar */}
      {d.kind !== 'area' && <polyline points={pts.map((p) => p.join(',')).join(' ')} stroke="transparent" strokeWidth={Math.max(1.4, d.width * 4)} fill="none" />}
      {d.kind === 'area' && <polygon points={pts.map((p) => p.join(',')).join(' ')} fill={d.color} fillOpacity={0.18} stroke={d.color} strokeWidth={d.width} strokeDasharray="0.8 0.4" />}
      {d.kind === 'line' && <line x1={pts[0][0]} y1={pts[0][1]} x2={b[0]} y2={b[1]} {...common} />}
      {d.kind === 'arrow' && (
        <>
          <line x1={pts[0][0]} y1={pts[0][1]} x2={b[0]} y2={b[1]} {...common} />
          <polygon points={arrowHead(pts[0][0], pts[0][1], b[0], b[1], head)} fill={d.color} />
        </>
      )}
      {d.kind === 'path' && (
        <>
          <polyline points={pts.map((p) => p.join(',')).join(' ')} {...common} strokeDasharray={`${d.width * 3} ${d.width * 2}`} />
          {pts.length > 1 && <polygon points={arrowHead(a[0], a[1], b[0], b[1], head)} fill={d.color} />}
        </>
      )}
    </g>
  );
}
