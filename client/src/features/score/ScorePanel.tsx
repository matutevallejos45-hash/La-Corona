import { useState } from 'react';
import type { GoalView, RoomState, TeamSide } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { scoreOf } from './Scoreboard';

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });

/** Pestaña «Marcador»: todos ven el historial de goles; solo el DM lo edita. */
export function ScorePanel({ state, room }: { state: RoomState; room: RoomApi }) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const sb = state.scoreboard;
  const { home, away } = scoreOf(sb);
  const [homeName, setHomeName] = useState(sb.homeName);
  const [awayName, setAwayName] = useState(sb.awayName);
  const [editing, setEditing] = useState<GoalView | null>(null);
  // Reinicia el formulario después de cada gol (así la asistencia no se repite sin querer).
  const [formKey, setFormKey] = useState(0);
  const teamName = (t: TeamSide) => (t === 'HOME' ? sb.homeName : sb.awayName);
  const result = (r: { ok: boolean; error?: string }, msg: string) => (r.ok ? toast(msg) : toast(r.error ?? 'Error', 'error'));

  return (
    <div className="stack">
      <div className="score-big">
        <span>{sb.homeName}</span>
        <b>
          {home} — {away}
        </b>
        <span>{sb.awayName}</span>
      </div>

      {isDM && (
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            void room.send('score:teams', { homeName, awayName }).then((r) => result(r, 'Equipos actualizados.'));
          }}
        >
          <h3 className="section-title">Equipos</h3>
          <div className="row2">
            <label>
              Local
              <input value={homeName} maxLength={30} onChange={(e) => setHomeName(e.target.value)} />
            </label>
            <label>
              Visitante
              <input value={awayName} maxLength={30} onChange={(e) => setAwayName(e.target.value)} />
            </label>
          </div>
          <button className="btn btn-sm" disabled={!homeName.trim() || !awayName.trim() || (homeName === sb.homeName && awayName === sb.awayName)}>
            Guardar nombres
          </button>
        </form>
      )}

      {isDM && (
        <GoalForm
          key={editing?.id ?? `new-${formKey}`}
          state={state}
          goal={editing}
          onCancel={() => setEditing(null)}
          onSubmit={(g) => {
            const ev = editing ? 'goal:update' : 'goal:add';
            void room.send(ev, editing ? { ...g, goalId: editing.id } : g).then((r) => {
              result(r, editing ? 'Gol corregido.' : '¡Gol registrado!');
              if (r.ok) {
                setEditing(null);
                setFormKey((k) => k + 1);
              }
            });
          }}
        />
      )}

      <ScorerTable state={state} />

      <h3 className="section-title">Goles ({sb.goals.length})</h3>
      {sb.goals.length === 0 && <p className="muted small">Todavía no hay goles.</p>}
      <ol className="goal-list">
        {sb.goals.map((g) => (
          <li key={g.id} className={editing?.id === g.id ? 'on' : ''}>
            <span className={`goal-side ${g.team === 'HOME' ? 'home' : 'away'}`}>{teamName(g.team)}</span>
            <span className="goal-scorer">
              ⚽ {g.scorerName}
              {g.assistName && <small className="goal-assist"> · Asist.: {g.assistName}</small>}
            </span>
            <time className="muted small">{time(g.createdAt)}</time>
            {isDM && (
              <span className="goal-actions">
                <button className="link-btn" onClick={() => setEditing(g)}>
                  Corregir
                </button>
                <button
                  className="link-btn danger"
                  onClick={() => {
                    if (confirm(`¿Eliminar el gol de ${g.scorerName}?`)) void room.send('goal:remove', { goalId: g.id }).then((r) => result(r, 'Gol eliminado.'));
                  }}
                >
                  Eliminar
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
      {!isDM && <p className="muted small">Solo el DM registra y corrige los goles.</p>}
      {isDM && state.sanctions.some((s) => !s.revokedAt) && (
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => {
            if (confirm('¿Retirar todas las tarjetas vigentes para empezar un partido nuevo? Quedan en el historial.'))
              void room.send('card:clearAll', {}).then((r) => (r.ok ? toast('Tarjetas reiniciadas.') : toast(r.error ?? 'Error', 'error')));
          }}
        >
          Nuevo partido: retirar todas las tarjetas
        </button>
      )}
    </div>
  );
}

function GoalForm({ state, goal, onSubmit, onCancel }: { state: RoomState; goal: GoalView | null; onSubmit: (g: { team: TeamSide; scorerCharacterId: string | null; scorerName: string; assistCharacterId: string | null; assistName: string }) => void; onCancel: () => void }) {
  const sb = state.scoreboard;
  const [team, setTeam] = useState<TeamSide>(goal?.team ?? 'HOME');
  const [scorer, setScorer] = useState<string>(goal ? (goal.scorerCharacterId ?? '__free') : (state.characters[0]?.id ?? '__free'));
  const [free, setFree] = useState(goal && !goal.scorerCharacterId ? goal.scorerName : '');
  const [assist, setAssist] = useState<string>(goal ? (goal.assistCharacterId ?? (goal.assistName ? '__free' : '__none')) : '__none');
  const [assistFree, setAssistFree] = useState(goal && !goal.assistCharacterId ? goal.assistName : '');
  const names = new Map(state.participants.map((p) => [p.id, p.displayName]));
  const sameAsScorer = assist !== '__none' && assist !== '__free' && assist === scorer;
  const valid = (scorer !== '__free' || free.trim().length > 0) && (assist !== '__free' || assistFree.trim().length > 0) && !sameAsScorer;
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({
          team,
          scorerCharacterId: scorer === '__free' ? null : scorer,
          scorerName: scorer === '__free' ? free.trim() : '',
          assistCharacterId: assist === '__free' || assist === '__none' ? null : assist,
          assistName: assist === '__free' ? assistFree.trim() : '',
        });
      }}
    >
      <h3 className="section-title">{goal ? 'Corregir gol' : 'Registrar gol'}</h3>
      <div className="seg">
        <button type="button" className={team === 'HOME' ? 'on' : ''} onClick={() => setTeam('HOME')}>
          {sb.homeName}
        </button>
        <button type="button" className={team === 'AWAY' ? 'on' : ''} onClick={() => setTeam('AWAY')}>
          {sb.awayName}
        </button>
      </div>
      <label>
        Autor del gol
        <select value={scorer} onChange={(e) => setScorer(e.target.value)}>
          {state.characters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.surname} ({names.get(c.ownerParticipantId ?? '') ?? 'sin jugador'})
            </option>
          ))}
          <option value="__free">Otro (escribir nombre)…</option>
        </select>
      </label>
      {scorer === '__free' && (
        <label>
          Nombre del autor
          <input value={free} maxLength={80} placeholder="Ej.: Shidou (NPC)" onChange={(e) => setFree(e.target.value)} autoFocus />
        </label>
      )}
      <label>
        Asistencia (opcional)
        <select value={assist} onChange={(e) => setAssist(e.target.value)}>
          <option value="__none">Sin asistencia</option>
          {state.characters.map((c) => (
            <option key={c.id} value={c.id} disabled={c.id === scorer}>
              {c.name} {c.surname} ({names.get(c.ownerParticipantId ?? '') ?? 'sin jugador'})
            </option>
          ))}
          <option value="__free">Otro (escribir nombre)…</option>
        </select>
      </label>
      {assist === '__free' && (
        <label>
          Nombre de quien asistió
          <input value={assistFree} maxLength={80} placeholder="Ej.: Shidou (NPC)" onChange={(e) => setAssistFree(e.target.value)} />
        </label>
      )}
      {sameAsScorer && <small className="danger">El autor del gol no puede darse la asistencia a sí mismo.</small>}
      <div className="row-gap">
        <button className="btn btn-gold" disabled={!valid}>
          {goal ? 'Guardar corrección' : '+ Gol'}
        </button>
        {goal && (
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

/** Goles y asistencias por jugador (se cuentan a partir de los goles registrados). */
function ScorerTable({ state }: { state: RoomState }) {
  const rows = new Map<string, { name: string; goals: number; assists: number }>();
  const key = (id: string | null, name: string) => id ?? `n:${name.toLowerCase()}`;
  for (const g of state.scoreboard.goals) {
    const k = key(g.scorerCharacterId, g.scorerName);
    const r = rows.get(k) ?? { name: g.scorerName, goals: 0, assists: 0 };
    r.goals++;
    rows.set(k, r);
    if (g.assistName) {
      const ka = key(g.assistCharacterId, g.assistName);
      const a = rows.get(ka) ?? { name: g.assistName, goals: 0, assists: 0 };
      a.assists++;
      rows.set(ka, a);
    }
  }
  const list = [...rows.values()].sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.name.localeCompare(b.name));
  if (!list.length) return null;
  return (
    <section>
      <h3 className="section-title">Goles y asistencias</h3>
      <table className="scorer-table">
        <thead>
          <tr>
            <th>Jugador</th>
            <th title="Goles">⚽ Goles</th>
            <th title="Asistencias">🅰 Asist.</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.goals}</td>
              <td>{r.assists}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
