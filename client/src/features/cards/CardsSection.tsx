import { useState } from 'react';
import { cardStatus, type CharacterView, type RoomState, type SanctionType } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';

const LABEL: Record<SanctionType, string> = {
  YELLOW: 'Amarilla',
  RED_DIRECT: 'Roja directa',
  RED_SECOND_YELLOW: 'Roja por doble amarilla',
};
const when = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Tarjetas del personaje: todos ven el estado y el historial; solo el DM aplica o retira. */
export function CardsSection({ c, state, room }: { c: CharacterView; state: RoomState; room: RoomApi }) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const st = cardStatus(state.sanctions, c.id);
  const history = state.sanctions.filter((s) => s.characterId === c.id).slice().reverse();
  const names = new Map(state.participants.map((p) => [p.id, p.displayName]));

  const give = (kind: 'YELLOW' | 'RED') => {
    setBusy(true);
    void room.send('card:give', { characterId: c.id, kind, reason }).then((r) => {
      setBusy(false);
      if (!r.ok) return toast(r.error, 'error');
      setReason('');
    });
  };
  const revoke = (id: string, label: string) => {
    const note = prompt(`Retirar «${label}». Motivo de la corrección (opcional):`, 'Aplicada por error');
    if (note === null) return;
    void room.send('card:revoke', { sanctionId: id, note }).then((r) => (r.ok ? toast('Sanción retirada.') : toast(r.error, 'error')));
  };

  const status = st.red === 'DIRECT' ? 'Expulsado (roja directa)' : st.red === 'SECOND_YELLOW' ? 'Expulsado (doble amarilla)' : st.yellows ? 'Amonestado (1 amarilla)' : 'Sin tarjetas';

  return (
    <section className="cards-section">
      <h3 className="section-title">Tarjetas</h3>
      <p className="card-status">
        {st.yellows > 0 && <i className="mini-card yellow" />}
        {st.red && <i className="mini-card red" />}
        <span>{status}</span>
      </p>
      {isDM && (
        <div className="stack-sm">
          <input value={reason} maxLength={200} placeholder="Motivo (opcional): ej. entrada fuerte" onChange={(e) => setReason(e.target.value)} disabled={!!st.red} />
          <div className="row-gap">
            <button className="btn btn-sm btn-yellow" disabled={busy || !!st.red} onClick={() => give('YELLOW')}>
              {st.yellows ? 'Segunda amarilla' : 'Amarilla'}
            </button>
            <button className="btn btn-sm btn-red" disabled={busy || !!st.red} onClick={() => give('RED')}>
              Roja directa
            </button>
            <button
              className="btn btn-sm btn-ghost"
              disabled={busy || !history.some((s) => s.revokedAt)}
              title="Quita de la lista las tarjetas retiradas de este jugador. Las vigentes se mantienen."
              onClick={() => {
                if (!confirm(`¿Limpiar el historial de tarjetas de ${c.name}? Se quitan las tarjetas retiradas; las vigentes se mantienen.`)) return;
                void room.send('card:clearHistory', { characterId: c.id }).then((r) => (r.ok ? toast('Historial de tarjetas limpio.') : toast(r.error, 'error')));
              }}
            >
              Limpiar historial
            </button>
          </div>
          {st.red && <small className="muted">Ya está expulsado. Para corregirlo, retirá la roja en el historial.</small>}
        </div>
      )}
      {history.length > 0 && (
        <ul className="sanction-list">
          {history.map((s) => (
            <li key={s.id} className={s.revokedAt ? 'revoked' : ''}>
              <i className={`mini-card ${s.type === 'YELLOW' ? 'yellow' : 'red'}`} />
              <span>
                <b>{LABEL[s.type]}</b>
                {s.reason && <> · {s.reason}</>}
                <small className="muted">
                  {' '}
                  · {when(s.createdAt)} · DM: {names.get(s.dmParticipantId ?? '') ?? '—'}
                </small>
                {s.revokedAt && (
                  <small className="muted">
                    <br />
                    Retirada {when(s.revokedAt)}
                    {s.revokeNote ? ` · ${s.revokeNote}` : ''}
                  </small>
                )}
              </span>
              {isDM && !s.revokedAt && (
                <button className="link-btn danger" onClick={() => revoke(s.id, LABEL[s.type])}>
                  Retirar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
