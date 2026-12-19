import type { CharacterView, RoomState } from '@shared/index';
import { assetUrl } from '../../services/config';

export function CharacterList({ state, onSelect, onImport, canImport }: { state: RoomState; onSelect: (id: string) => void; onImport: () => void; canImport: boolean }) {
  const names = new Map(state.participants.map((p) => [p.id, p.displayName]));
  const mine = state.characters.filter((c) => c.ownerParticipantId === state.me.participantId);
  const others = state.characters.filter((c) => c.ownerParticipantId !== state.me.participantId);
  const row = (c: CharacterView) => {
    const onField = state.tokens.some((t) => t.characterId === c.id);
    const img = assetUrl(c.avatarUrl);
    return (
      <li key={c.id}>
        <button className="char-row" onClick={() => onSelect(c.id)}>
          <span className="avatar-sm">{img ? <img src={img} alt="" /> : `${c.name[0] ?? ''}${c.surname[0] ?? ''}`}</span>
          <span className="char-row-name">
            <b>
              {c.name} {c.surname}
            </b>
            <small className="muted">
              Nv. {c.level} · {names.get(c.ownerParticipantId ?? '') ?? 'sin jugador'}
            </small>
          </span>
          <span className={`pill ${onField ? 'pill-on' : ''}`}>{onField ? 'En campo' : 'Banco'}</span>
        </button>
      </li>
    );
  };
  return (
    <div className="stack">
      <button className="btn btn-gold btn-block" disabled={!canImport} onClick={onImport} title={canImport ? '' : 'El DM no habilitó la importación'}>
        Importar personaje (JSON)
      </button>
      {!canImport && <p className="muted small">El DM no habilitó la importación de personajes.</p>}
      <h3 className="section-title">Mis personajes</h3>
      {mine.length === 0 && <p className="muted small">Todavía no importaste ningún personaje.</p>}
      <ul className="char-list">{mine.map(row)}</ul>
      <h3 className="section-title">Todos los personajes</h3>
      {others.length === 0 && <p className="muted small">Nadie más importó personajes.</p>}
      <ul className="char-list">{others.map(row)}</ul>
    </div>
  );
}
