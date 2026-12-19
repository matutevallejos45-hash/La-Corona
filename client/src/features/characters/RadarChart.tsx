import { ATTRIBUTES, type Attribute } from '@shared/index';

/** Radar hexagonal 0–100, mismos ejes y orden que el creador de fichas. */
export function RadarChart({ values, size = 260 }: { values: Record<Attribute, number>; size?: number }) {
  const W = 320;
  const cx = W / 2;
  const cy = W / 2;
  const R = 104;
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 6;
    const r = (Math.max(0, v) / 100) * R;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  };
  const hex = (lvl: number) =>
    ATTRIBUTES.map((_, i) => pt(i, lvl))
      .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
  const shape = ATTRIBUTES.map((a, i) => pt(i, values[a] ?? 0));
  return (
    <svg className="radar" viewBox={`0 0 ${W} ${W}`} width={size} height={size} role="img" aria-label={`Radar: ${ATTRIBUTES.map((a) => `${a} ${values[a]}`).join(', ')}`}>
      <defs>
        <radialGradient id="radarFill" cx="50%" cy="50%" r="60%">
          <stop offset="0%" stopColor="#1f8bff" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#1f8bff" stopOpacity="0.5" />
        </radialGradient>
      </defs>
      {[20, 40, 60, 80, 100].map((l) => (
        <polygon key={l} points={hex(l)} className={l === 100 ? 'radar-ring outer' : 'radar-ring'} />
      ))}
      {ATTRIBUTES.map((_, i) => {
        const p = pt(i, 100);
        return <line key={i} x1={cx} y1={cy} x2={p.x} y2={p.y} className="radar-axis" />;
      })}
      {[0, 20, 40, 60, 80, 100].map((l) => {
        const p = pt(0, l);
        return (
          <text key={l} x={p.x + 4} y={p.y + 3} className="radar-scale">
            {l}
          </text>
        );
      })}
      <polygon points={shape.map((p) => `${p.x},${p.y}`).join(' ')} fill="url(#radarFill)" stroke="#5cc8ff" strokeWidth={2} />
      {shape.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={3.5} fill="#ffcc00" />
      ))}
      {ATTRIBUTES.map((a, i) => {
        const p = pt(i, 128);
        return (
          <g key={a}>
            <text x={p.x} y={p.y - 4} textAnchor="middle" className="radar-label">
              {a}
            </text>
            <text x={p.x} y={p.y + 12} textAnchor="middle" className="radar-value">
              {values[a]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
