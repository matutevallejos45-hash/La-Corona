import { useEffect, useState } from 'react';
import type { DiceRollView } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { rollSummary } from './rollText';

const SHOW_MS = 7000;
const MAX = 4;

/**
 * Tiradas en pantalla para todos, en tiempo real. Solo muestra tiradas nuevas que llegan en vivo
 * (no el historial al entrar o reconectar). El historial sigue en su pestaña.
 */
export function RollOverlay({ room }: { room: RoomApi }) {
  const [items, setItems] = useState<DiceRollView[]>([]);
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const off = room.onRoll((r) => {
      setItems((l) => (l.some((x) => x.id === r.id) ? l : [...l, r].slice(-MAX)));
      const t = setTimeout(() => {
        timers.delete(t);
        setItems((l) => l.filter((x) => x.id !== r.id));
      }, SHOW_MS);
      timers.add(t);
    });
    return () => {
      off();
      timers.forEach(clearTimeout);
    };
  }, [room.onRoll]);
  if (!items.length) return null;
  return (
    <div className="roll-overlay" aria-live="polite">
      {items.map((r) => (
        <div key={r.id} className={`roll-pop ${r.critical ?? ''}`} onClick={() => setItems((l) => l.filter((x) => x.id !== r.id))}>
          <div className="rp-head">
            <b>{r.participantName.toUpperCase()}</b>
            {r.characterName && <span> — Personaje: {r.characterName}</span>}
          </div>
          {r.action && <div className="rp-action">{r.action}</div>}
          <div className="rp-line">
            {rollSummary(r)}
          </div>
          {r.critical && <div className="rp-crit">{r.critical === 'nat20' ? '¡NAT 20!' : 'NAT 1'}</div>}
        </div>
      ))}
    </div>
  );
}
