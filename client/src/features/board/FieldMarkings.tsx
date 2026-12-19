import { memo } from 'react';
import { fieldMarkings, type FieldSettings } from '@shared/index';

/** Campo de fútbol visto desde arriba. Unidades: metros. Arcos a izquierda y derecha. */
export const FieldMarkings = memo(function FieldMarkings({ f }: { f: FieldSettings }) {
  const L = f.length;
  const W = f.width;
  const m = fieldMarkings(f);
  const sw = f.lineWidth;
  const stripes = f.stripes ? Math.max(6, Math.round(L / 8.75)) : 0;
  const cy = W / 2;
  const line = { stroke: f.lineColor, strokeWidth: sw, fill: 'none' } as const;
  // Arco del área: parte del círculo de 9,15 m alrededor del punto penal que queda fuera del área.
  const arcR = m.centerCircle;
  const dx = m.penaltyDepth - m.penaltySpot;
  const arcDy = dx < arcR ? Math.sqrt(arcR * arcR - dx * dx) : 0;
  return (
    <g className="field-markings" pointerEvents="none">
      <rect x={-6} y={-6} width={L + 12} height={W + 12} fill={shade(f.grassColor, -0.18)} />
      <rect x={0} y={0} width={L} height={W} fill={f.grassColor} />
      {Array.from({ length: stripes }, (_, i) =>
        i % 2 ? <rect key={i} x={(i * L) / stripes} y={0} width={L / stripes} height={W} fill="#000" opacity={0.07} /> : null,
      )}
      {/* Líneas laterales y de meta */}
      <rect x={0} y={0} width={L} height={W} {...line} />
      {/* Línea central y círculo central */}
      <line x1={L / 2} y1={0} x2={L / 2} y2={W} {...line} />
      <circle cx={L / 2} cy={cy} r={m.centerCircle} {...line} />
      <circle cx={L / 2} cy={cy} r={m.spotRadius} fill={f.lineColor} />
      {f.showAreas &&
        [0, 1].map((side) => {
          const s = side === 0 ? 1 : -1;
          const x0 = side === 0 ? 0 : L;
          const spotX = x0 + s * m.penaltySpot;
          return (
            <g key={side}>
              {/* Área grande */}
              <rect x={side === 0 ? 0 : L - m.penaltyDepth} y={cy - m.penaltyWidth / 2} width={m.penaltyDepth} height={m.penaltyWidth} {...line} />
              {/* Área chica */}
              <rect x={side === 0 ? 0 : L - m.goalAreaDepth} y={cy - m.goalAreaWidth / 2} width={m.goalAreaDepth} height={m.goalAreaWidth} {...line} />
              {/* Punto penal */}
              <circle cx={spotX} cy={cy} r={m.spotRadius} fill={f.lineColor} />
              {arcDy > 0 && (
                <path
                  d={`M ${x0 + s * m.penaltyDepth} ${cy - arcDy} A ${arcR} ${arcR} 0 0 ${side === 0 ? 1 : 0} ${x0 + s * m.penaltyDepth} ${cy + arcDy}`}
                  {...line}
                />
              )}
              {/* Arco */}
              <rect
                x={side === 0 ? -m.goalDepth : L}
                y={cy - m.goalWidth / 2}
                width={m.goalDepth}
                height={m.goalWidth}
                fill="rgba(255,255,255,0.12)"
                stroke={f.lineColor}
                strokeWidth={sw}
              />
            </g>
          );
        })}
      {/* Esquinas */}
      {[
        [0, 0, 0, 1],
        [L, 0, 1, 1],
        [0, W, 0, 0],
        [L, W, 1, 0],
      ].map(([x, y, right, top], i) => {
        const r = m.cornerRadius;
        const sx = right ? -1 : 1;
        const sy = top ? 1 : -1;
        return <path key={i} d={`M ${x + sx * r} ${y} A ${r} ${r} 0 0 ${right === top ? 1 : 0} ${x} ${y + sy * r}`} {...line} />;
      })}
    </g>
  );
});

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt)))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
