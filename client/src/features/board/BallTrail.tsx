import { useEffect, useRef, useState } from 'react';

const LIFE_MS = 650; // cuánto dura cada punto de la estela
const GAP_MS = 250; // si la pelota estuvo quieta más que esto, la estela empieza de nuevo
const MAX_POINTS = 48;

/**
 * Estela estética de la pelota mientras se mueve (local o de otro jugador).
 * Se arma con las posiciones que ya recibe el tablero: no envía nada al servidor.
 * Solo anima (requestAnimationFrame) mientras hay estela visible.
 */
export function BallTrail({ x, y }: { x: number; y: number }) {
  const pts = useRef<{ x: number; y: number; t: number }[]>([]);
  const raf = useRef<number | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const now = performance.now();
    const list = pts.current;
    const last = list[list.length - 1];
    if (last && last.x === x && last.y === y) return;
    if (!last || now - last.t > GAP_MS) list.length = 0;
    list.push({ x, y, t: now });
    if (list.length > MAX_POINTS) list.shift();
    if (raf.current === null && list.length > 1) {
      const loop = () => {
        const t = performance.now();
        const l = pts.current;
        while (l.length && t - l[0].t > LIFE_MS) l.shift();
        setTick((n) => n + 1);
        raf.current = l.length > 1 ? requestAnimationFrame(loop) : null;
        if (raf.current === null) l.length = 0;
      };
      raf.current = requestAnimationFrame(loop);
    }
  }, [x, y]);

  useEffect(
    () => () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    },
    [],
  );

  const list = pts.current;
  if (list.length < 2) return null;
  const now = performance.now();
  return (
    <g className="ball-trail" pointerEvents="none">
      {list.slice(1).map((p, i) => {
        const a = list[i];
        const life = Math.max(0, 1 - (now - p.t) / LIFE_MS);
        const pos = (i + 1) / list.length;
        return <line key={i} x1={a.x} y1={a.y} x2={p.x} y2={p.y} stroke="#5cc8ff" strokeOpacity={0.55 * life * pos} strokeWidth={0.25 + 1.1 * pos * life} strokeLinecap="round" />;
      })}
    </g>
  );
}
