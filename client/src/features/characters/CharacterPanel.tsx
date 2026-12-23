import { useRef, useState } from 'react';
import { ATTRIBUTES, NARRATIVE_FIELDS, SKILLS, formatBonus, modifierFor, proficiencyBonus, rankFor, type CharacterView, type RoomState } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { api } from '../../services/api';
import { assetUrl } from '../../services/config';
import { sessions } from '../../services/sessions';
import { CardsSection } from '../cards/CardsSection';
import { CharacterRollForm } from '../dice/CharacterRollForm';
import { ImportDialog } from './ImportDialog';
import { RadarChart } from './RadarChart';

const NARR: Record<string, keyof CharacterView> = { historia: 'story', gustos: 'likes', disgustos: 'dislikes', conexiones: 'connections', objetivos: 'goals', arma: 'weapon' };

interface Props {
  c: CharacterView;
  state: RoomState;
  room: RoomApi;
  canPlace: boolean;
  canMove: boolean;
  onPlace: () => void;
  onClose: () => void;
}

/** Panel lateral del personaje: solo lectura de estadísticas (no se editan en el tablero). */
export function CharacterPanel({ c, state, room, canPlace, canMove, onPlace, onClose }: Props) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const mine = c.ownerParticipantId === state.me.participantId;
  const owner = state.participants.find((p) => p.id === c.ownerParticipantId);
  const token = state.tokens.find((t) => t.characterId === c.id);
  const prof = proficiencyBonus(c.level);
  const [showImport, setShowImport] = useState(false);
  const [rolling, setRolling] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const img = assetUrl(c.avatarUrl);
  const updatesLocked = state.room.settings.lockCharacterUpdates && !isDM;

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return toast('Usa una imagen PNG, JPEG o WebP.', 'error');
    if (file.size > 512 * 1024) return toast('La imagen supera 512 KB.', 'error');
    const s = sessions.get(state.room.id);
    try {
      await api.uploadAvatar(state.room.id, s!.sessionToken, c.id, file);
      toast('Imagen actualizada.', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  return (
    <div className="char-panel">
      <header className="char-head">
        <div className="avatar-lg">{img ? <img src={img} alt="" /> : <span>{`${c.name[0] ?? ''}${c.surname[0] ?? ''}`}</span>}</div>
        <div className="char-title">
          <h2>
            {c.name} <span className="gold">{c.surname}</span>
          </h2>
          <p className="muted small">
            {c.age !== null ? `${c.age} años · ` : ''}Jugador: {owner?.displayName ?? 'sin asignar'}
          </p>
          {token && (
            <p className="muted small">
              En el campo · x {token.x.toFixed(3)} · y {token.y.toFixed(3)}
            </p>
          )}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar panel">
          ✕
        </button>
      </header>

      <div className="big-numbers">
        <div>
          <small>NIVEL</small>
          <b>{c.level}</b>
        </div>
        <div>
          <small>EGO</small>
          <b className="gold">{c.ego}</b>
        </div>
        <div>
          <small>COMPETENCIA</small>
          <b>{formatBonus(prof)}</b>
        </div>
      </div>

      <div className="actions-row">
        {!token && canPlace && (
          <button className="btn btn-gold" onClick={onPlace}>
            Colocar en el campo
          </button>
        )}
        {token && canPlace && (
          <button className="btn btn-ghost" onClick={() => void room.send('token:remove', { tokenId: token.id }).then((r) => !r.ok && toast(r.error, 'error'))}>
            Retirar del campo
          </button>
        )}
        {(mine || isDM) && (
          <button className="btn" onClick={() => setRolling((v) => !v)}>
            {rolling ? 'Ocultar tirada' : 'Tirar dados'}
          </button>
        )}
      </div>

      {token && canMove && (
        <label className="field inline">
          <span>Tamaño de la ficha</span>
          <input
            type="range"
            min={0.5}
            max={3}
            step={0.1}
            defaultValue={token.size}
            onPointerUp={(e) => void room.send('token:resize', { tokenId: token.id, size: Number((e.target as HTMLInputElement).value) })}
            onKeyUp={(e) => void room.send('token:resize', { tokenId: token.id, size: Number((e.target as HTMLInputElement).value) })}
          />
        </label>
      )}

      {rolling && (
        <section className="sub-card">
          <CharacterRollForm room={room} characters={[c]} initialCharacterId={c.id} />
        </section>
      )}

      <CardsSection c={c} state={state} room={room} />

      <section>
        <RadarChart values={c.stats} size={250} />
      </section>

      <section>
        <h3 className="section-title">Estadísticas</h3>
        <table className="stats-table">
          <thead>
            <tr>
              <th>Atributo</th>
              <th>Valor</th>
              <th>Rango</th>
              <th>Mod.</th>
            </tr>
          </thead>
          <tbody>
            {ATTRIBUTES.map((a) => (
              <tr key={a}>
                <td>{a}</td>
                <td className="num">{c.stats[a]}</td>
                <td>
                  <span className={`rank rank-${rankFor(c.stats[a])}`}>{rankFor(c.stats[a])}</span>
                </td>
                <td className="num">{formatBonus(modifierFor(c.stats[a]))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h3 className="section-title">Skills</h3>
        {c.skills.length === 0 && <p className="muted small">Sin Skills elegidas.</p>}
        <ul className="skill-list">
          {SKILLS.filter((s) => c.skills.includes(s.id)).map((s) => (
            <li key={s.id}>
              <span>{s.name}</span>
              <small className="muted">{s.attribute}</small>
              <b>{formatBonus(modifierFor(c.stats[s.attribute]) + prof)}</b>
            </li>
          ))}
        </ul>
      </section>

      {NARRATIVE_FIELDS.map((f) => {
        const v = c[NARR[f.key]] as string;
        if (!v) return null;
        return (
          <section key={f.key}>
            <h3 className="section-title">{f.key === 'arma' ? 'Arma (capacidad distintiva)' : f.label}</h3>
            <p className="prose">{v}</p>
          </section>
        );
      })}

      {(mine || isDM) && (
        <section className="sub-card">
          <h3 className="section-title">Ficha</h3>
          <div className="actions-row">
            <button className="btn" disabled={updatesLocked} title={updatesLocked ? 'El DM bloqueó las actualizaciones' : ''} onClick={() => setShowImport(true)}>
              Actualizar desde JSON
            </button>
            <button className="btn btn-ghost" onClick={() => fileRef.current?.click()}>
              {c.avatarUrl ? 'Cambiar imagen' : 'Subir imagen'}
            </button>
            {c.avatarUrl && (
              <button
                className="btn btn-ghost"
                onClick={() => void api.deleteAvatar(state.room.id, sessions.get(state.room.id)!.sessionToken, c.id).catch((e) => toast((e as Error).message, 'error'))}
              >
                Quitar imagen
              </button>
            )}
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => void upload(e.target.files?.[0])} />
          </div>
          {updatesLocked && <p className="muted small">El DM bloqueó las actualizaciones de fichas durante esta sesión.</p>}
          <p className="muted small">El JSON del creador no incluye imagen: puedes subir una (PNG, JPEG o WebP, máx. 512 KB).</p>
        </section>
      )}

      {isDM && (
        <section className="sub-card">
          <h3 className="section-title">DM</h3>
          <label className="field">
            <span>Controlado por</span>
            <select
              value={c.ownerParticipantId ?? ''}
              onChange={(e) => void room.send('character:reassign', { characterId: c.id, participantId: e.target.value || null }).then((r) => !r.ok && toast(r.error, 'error'))}
            >
              <option value="">Nadie</option>
              {state.participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} {p.role === 'DM' ? '(DM)' : ''}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn-danger"
            onClick={() => {
              if (confirm(`¿Eliminar a ${c.name} ${c.surname} de la partida? Se borran su ficha y su ficha del campo.`)) {
                void room.send('character:delete', { characterId: c.id }).then((r) => (r.ok ? onClose() : toast(r.error, 'error')));
              }
            }}
          >
            Eliminar personaje
          </button>
        </section>
      )}

      {showImport && <ImportDialog room={room} replace={c} onClose={() => setShowImport(false)} />}
    </div>
  );
}
