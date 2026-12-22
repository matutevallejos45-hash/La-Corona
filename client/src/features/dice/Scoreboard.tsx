import { useEffect, useRef, useState } from 'react';
import type { ScoreboardView } from '@shared/index';

export const scoreOf = (sb: ScoreboardView) => ({
  home: sb.goals.filter((g) => g.team === 'HOME').length,
  away: sb.goals.filter((g) => g.team === 'AWAY').length,
});

/** Marcador superior, estilo transmisión Blue Lock. Solo lectura: los goles los carga el DM. */
export function Scoreboard({ sb, onOpen }: { sb: ScoreboardView; onOpen?: () => void }) {
  const { home, away } = scoreOf(sb);
  // Destello breve cuando cambia el resultado.
  const prev = useRef(`${home}-${away}`);
  const [flash, setFlash] = useState<'HOME' | 'AWAY' | null>(null);
  useEffect(() => {
    const [ph, pa] = prev.current.split('-').map(Number);
    prev.current = `${home}-${away}`;
    const side = home > ph ? 'HOME' : away > pa ? 'AWAY' : null;
    if (!side) return;
    setFlash(side);
    const t = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(t);
  }, [home, away]);
  return (
    <button className="scoreboard" onClick={onOpen} title="Ver goles" aria-label={`${sb.homeName} ${home}, ${sb.awayName} ${away}`}>
      <span className="sb-team sb-home">{sb.homeName}</span>
      <span className={`sb-num ${flash === 'HOME' ? 'flash' : ''}`}>{home}</span>
      <span className="sb-sep" aria-hidden>
        —
      </span>
      <span className={`sb-num ${flash === 'AWAY' ? 'flash' : ''}`}>{away}</span>
      <span className="sb-team sb-away">{sb.awayName}</span>
    </button>
  );
}
