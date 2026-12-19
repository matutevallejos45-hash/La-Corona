import { useEffect, useRef } from 'react';
import type { DiceRollView } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { RollCard } from './RollCard';

export function HistoryPanel({ rolls, room, isDM }: { rolls: DiceRollView[]; room: RoomApi; isDM: boolean }) {
  const toast = useToast();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [rolls.length]);
  return (
    <div className="history">
      <div className="row between">
        <p className="muted small">Todas las tiradas se generan en el servidor y todos ven el mismo resultado.</p>
        {isDM && rolls.length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={() => void room.send('history:clear').then((r) => !r.ok && toast(r.error, 'error'))}>
            Limpiar historial
          </button>
        )}
      </div>
      {rolls.length === 0 && <p className="muted">Todavía no hay tiradas.</p>}
      <div className="history-list">
        {rolls.map((r) => (
          <RollCard key={r.id} r={r} />
        ))}
        <div ref={end} />
      </div>
    </div>
  );
}
