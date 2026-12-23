import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, CardAnnounce, ClientToServerEvents, DiceRollView, SoundEffect, RoomState, SaveStatus, ServerToClientEvents, TraceView } from '@shared/index';
import { SERVER_URL, SERVER_URL_ERROR } from '../services/config';
import { newActionId } from '../services/sessions';

type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
export type Connection = 'connecting' | 'connected' | 'reconnecting' | 'offline';

type Action =
  | { type: 'full'; state: RoomState }
  | { type: 'patch'; fn: (s: RoomState) => RoomState };

function reducer(s: RoomState | null, a: Action): RoomState | null {
  if (a.type === 'full') return a.state;
  return s ? a.fn(s) : s;
}

const upsert = <T extends { id: string }>(list: T[], item: T) => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
};

export interface Ended {
  reason: string;
  message: string;
}

/**
 * Conexión Socket.IO con la sala. El estado viene siempre del servidor:
 * al conectar o reconectar se recibe el estado completo.
 */
export function useRoom(roomId: string, sessionToken: string | null) {
  const [state, dispatch] = useReducer(reducer, null);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [save, setSave] = useState<{ status: SaveStatus; at: string; message?: string } | null>(null);
  const [ended, setEnded] = useState<Ended | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const socketRef = useRef<AppSocket | null>(null);
  /** Trazos temporales (fuera de RoomState para no re-renderizar todo el tablero). */
  const [traces, setTraces] = useState<TraceView[]>([]);
  /** Suscriptores a tiradas EN VIVO (no se disparan con el historial al reconectar). */
  const rollListeners = useRef(new Set<(r: DiceRollView) => void>());
  /** Suscriptores a anuncios de tarjetas y sonidos EN VIVO. */
  const cardListeners = useRef(new Set<(a: CardAnnounce) => void>());
  const soundListeners = useRef(new Set<(p: { id: string; effect: SoundEffect }) => void>());
  const patch = useCallback((fn: (s: RoomState) => RoomState) => dispatch({ type: 'patch', fn }), []);

  useEffect(() => {
    if (!sessionToken) return;
    // Sin una URL de backend válida no se intenta conectar a un host equivocado.
    if (SERVER_URL_ERROR) {
      setAuthError(SERVER_URL_ERROR);
      setConnection('offline');
      return;
    }
    // SERVER_URL ya es un origin limpio (https://host). Vacía solo en desarrollo: mismo origen + proxy de Vite.
    const socket: AppSocket = io(SERVER_URL || undefined, {
      auth: { roomId, sessionToken },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionDelayMax: 6000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnection('connected');
      setAuthError(null);
    });
    socket.on('disconnect', (reason) => {
      setConnection(reason === 'io client disconnect' ? 'offline' : 'reconnecting');
      // El servidor cerró la conexión (expulsión, cierre): no reintentar salvo que siga siendo válida.
      if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 1500);
    });
    socket.io.on('reconnect_attempt', () => setConnection('reconnecting'));
    socket.on('connect_error', (err) => {
      const reason = (err as Error & { data?: { reason?: string } }).data?.reason;
      if (reason) {
        setAuthError(err.message);
        socket.disconnect();
        setConnection('offline');
      } else setConnection('reconnecting');
    });

    socket.on('state:full', (s) => dispatch({ type: 'full', state: s }));
    socket.on('room:info', (room) => patch((s) => ({ ...s, room })));
    socket.on('room:settings', (settings) => patch((s) => ({ ...s, room: { ...s.room, settings } })));
    socket.on('participants', (participants) => patch((s) => ({ ...s, participants })));
    socket.on('character:upsert', (c) => patch((s) => ({ ...s, characters: upsert(s.characters, c) })));
    socket.on('character:removed', ({ characterId }) =>
      patch((s) => ({ ...s, characters: s.characters.filter((c) => c.id !== characterId), tokens: s.tokens.filter((t) => t.characterId !== characterId) })),
    );
    socket.on('token:upsert', (t) => patch((s) => ({ ...s, tokens: upsert(s.tokens, t) })));
    socket.on('token:removed', ({ tokenId }) => patch((s) => ({ ...s, tokens: s.tokens.filter((t) => t.id !== tokenId) })));
    socket.on('token:moving', ({ tokenId, x, y }) => patch((s) => ({ ...s, tokens: s.tokens.map((t) => (t.id === tokenId ? { ...t, x, y } : t)) })));
    socket.on('token:locks', (locks) => patch((s) => ({ ...s, locks })));
    socket.on('ball:moving', ({ x, y }) => patch((s) => ({ ...s, board: { ...s.board, ball: { ...s.board.ball, x, y } } })));
    socket.on('ball:update', (ball) => patch((s) => ({ ...s, board: { ...s.board, ball } })));
    socket.on('markers', (markers) => patch((s) => ({ ...s, board: { ...s.board, markers } })));
    socket.on('drawings', (drawings) => patch((s) => ({ ...s, board: { ...s.board, drawings } })));
    socket.on('field', (fieldSettings) => patch((s) => ({ ...s, board: { ...s.board, fieldSettings } })));
    socket.on('board:full', ({ board, tokens }) => patch((s) => ({ ...s, board, tokens, locks: {} })));
    socket.on('roll:new', (r) => {
      patch((s) => (s.rolls.some((x) => x.id === r.id) ? s : { ...s, rolls: [...s.rolls, r].slice(-200) }));
      rollListeners.current.forEach((fn) => fn(r));
    });
    socket.on('scoreboard', (scoreboard) => patch((s) => ({ ...s, scoreboard })));
    socket.on('categories', (categories) => patch((s) => ({ ...s, categories })));
    socket.on('sanctions', (sanctions) => patch((s) => ({ ...s, sanctions })));
    socket.on('card:announce', (a) => cardListeners.current.forEach((fn) => fn(a)));
    socket.on('sound', (p) => soundListeners.current.forEach((fn) => fn(p)));
    socket.on('trace:points', (t) =>
      setTraces((list) => {
        const i = list.findIndex((x) => x.id === t.id);
        if (i < 0) return [...list, { id: t.id, participantId: t.participantId, color: t.color, points: t.points }];
        const next = list.slice();
        next[i] = { ...next[i], points: [...next[i].points, ...t.points] };
        return next;
      }),
    );
    socket.on('trace:remove', ({ id }) => setTraces((list) => list.filter((x) => x.id !== id)));
    socket.on('history:cleared', () => patch((s) => ({ ...s, rolls: [] })));
    socket.on('snapshots', (snapshots) => patch((s) => ({ ...s, snapshots })));
    socket.on('save:status', (st) => setSave(st));
    socket.on('session:ended', (e) => {
      setEnded(e);
      socket.io.opts.reconnection = false;
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [roomId, sessionToken, patch]);

  /** Envía una acción con id único y espera la respuesta del servidor (con reintento si se corta). */
  const send = useCallback(
    <E extends keyof ClientToServerEvents>(event: E, payload: Record<string, unknown> = {}): Promise<{ ok: true; data?: any } | { ok: false; error: string }> => {
      const socket = socketRef.current;
      if (!socket) return Promise.resolve({ ok: false, error: 'Sin conexión.' });
      const body = { actionId: newActionId(), ...payload };
      return new Promise((resolve) => {
        const attempt = (n: number) => {
          (socket.timeout(8000) as unknown as { emit: (e: string, p: unknown, cb: (err: Error | null, r: Parameters<Ack>[0]) => void) => void }).emit(
            event,
            body,
            (err, res) => {
              if (err) {
                // Mismo actionId: el servidor no la procesa dos veces.
                if (n < 2) return attempt(n + 1);
                return resolve({ ok: false, error: 'El servidor no respondió. Revisa tu conexión.' });
              }
              resolve(res);
            },
          );
        };
        attempt(0);
      });
    },
    [],
  );

  /** Eventos continuos (arrastre): sin ack, se descartan si hay congestión. */
  const stream = useCallback((event: 'token:move' | 'ball:move', payload: Record<string, unknown>, reliable = false) => {
    const s = socketRef.current;
    if (!s) return;
    // Volátil descarta el paquete si el anterior todavía no salió: con varios elementos a la vez
    // (ficha + pelota) se perdería uno, así que en ese caso se envía normal (ya va a ~30 Hz).
    if (reliable) s.emit(event as 'token:move', payload as never);
    else s.volatile.emit(event as 'token:move', payload as never);
  }, []);

  const grab = useCallback((tokenId: string) => {
    const socket = socketRef.current;
    if (!socket) return Promise.resolve({ ok: false as const, error: 'Sin conexión.' });
    return new Promise<{ ok: boolean; error?: string }>((resolve) => socket.emit('token:grab', { tokenId }, (r) => resolve(r as { ok: boolean; error?: string })));
  }, []);

  const resync = useCallback(() => {
    socketRef.current?.emit('room:sync', (r) => {
      if (r.ok && r.data) dispatch({ type: 'full', state: r.data });
    });
  }, []);

  /** Escucha tiradas nuevas en vivo. Devuelve la función para dejar de escuchar. */
  const onRoll = useCallback((fn: (r: DiceRollView) => void) => {
    rollListeners.current.add(fn);
    return () => {
      rollListeners.current.delete(fn);
    };
  }, []);

  const onCard = useCallback((fn: (a: CardAnnounce) => void) => {
    cardListeners.current.add(fn);
    return () => {
      cardListeners.current.delete(fn);
    };
  }, []);
  const onSound = useCallback((fn: (p: { id: string; effect: SoundEffect }) => void) => {
    soundListeners.current.add(fn);
    return () => {
      soundListeners.current.delete(fn);
    };
  }, []);

  /** Trazo temporal propio: se dibuja localmente y se envía a la sala (volátil). */
  const drawTrace = useCallback((id: string, color: string, points: [number, number][], participantId: string) => {
    setTraces((list) => {
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) return [...list, { id, participantId, color, points }];
      const next = list.slice();
      next[i] = { ...next[i], points: [...next[i].points, ...points] };
      return next;
    });
    const traceId = id.slice(id.indexOf(':') + 1);
    socketRef.current?.volatile.emit('trace:draw', { traceId, points, color });
  }, []);

  const endTrace = useCallback((id: string) => {
    socketRef.current?.emit('trace:end', { traceId: id.slice(id.indexOf(':') + 1) });
    // Respaldo local por si se pierde el aviso del servidor (vence a los 4 s).
    setTimeout(() => setTraces((list) => list.filter((x) => x.id !== id)), 6000);
  }, []);

  return { state, connection, save, ended, authError, send, stream, grab, patch, resync, traces, onRoll, onCard, onSound, drawTrace, endTrace };
}

export type RoomApi = ReturnType<typeof useRoom>;
