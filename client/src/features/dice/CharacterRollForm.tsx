import { useEffect, useState } from 'react';
import { ATTRIBUTES, DICE_SIDES, SKILLS_BY_ATTRIBUTE, formatBonus, modifierFor, proficiencyBonus, type Attribute, type CharacterView, type DiceRollView } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';

/** Tirada de personaje: dado + mod. del atributo + competencia (si posee la Skill) + bonificación. */
export function CharacterRollForm({ room, characters, initialCharacterId, onRolled }: { room: RoomApi; characters: CharacterView[]; initialCharacterId?: string | null; onRolled?: (r: DiceRollView) => void }) {
  const toast = useToast();
  const [characterId, setCharacterId] = useState(initialCharacterId ?? characters[0]?.id ?? '');
  const [attribute, setAttribute] = useState<Attribute>('DRIBBLE');
  const [skillId, setSkillId] = useState<string>('');
  const [dieSides, setDieSides] = useState(20);
  const [dieCount, setDieCount] = useState(1);
  const [extra, setExtra] = useState(0);
  const [action, setAction] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialCharacterId) setCharacterId(initialCharacterId);
  }, [initialCharacterId]);
  useEffect(() => {
    if (!characters.some((c) => c.id === characterId)) setCharacterId(characters[0]?.id ?? '');
  }, [characters, characterId]);

  const c = characters.find((x) => x.id === characterId);
  if (!characters.length) return <p className="muted small">No tienes personajes con los que tirar. Importa tu ficha primero.</p>;
  const mod = c ? modifierFor(c.stats[attribute]) : 0;
  const prof = c && skillId && c.skills.includes(skillId) ? proficiencyBonus(c.level) : 0;

  async function roll() {
    if (!c) return;
    setBusy(true);
    const r = await room.send('dice:character', { characterId: c.id, attribute, skillId: skillId || null, dieSides, dieCount, extraBonus: extra, action });
    setBusy(false);
    if (!r.ok) return toast(r.error, 'error');
    onRolled?.(r.data as DiceRollView);
  }

  return (
    <div className="roll-form">
      {characters.length > 1 || !initialCharacterId ? (
        <label className="field">
          <span>Personaje</span>
          <select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
            {characters.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} {x.surname}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="grid2">
        <label className="field">
          <span>Atributo</span>
          <select
            value={attribute}
            onChange={(e) => {
              setAttribute(e.target.value as Attribute);
              setSkillId('');
            }}
          >
            {ATTRIBUTES.map((a) => (
              <option key={a} value={a}>
                {a} {c ? `(${c.stats[a]} · ${formatBonus(modifierFor(c.stats[a]))})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Skill</span>
          <select value={skillId} onChange={(e) => setSkillId(e.target.value)}>
            <option value="">Sin Skill</option>
            {SKILLS_BY_ATTRIBUTE[attribute].map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} {c?.skills.includes(s.id) ? '★' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid3">
        <label className="field">
          <span>Dado</span>
          <select value={dieSides} onChange={(e) => setDieSides(Number(e.target.value))}>
            {DICE_SIDES.map((d) => (
              <option key={d} value={d}>
                D{d}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Cantidad</span>
          <input type="number" min={1} max={50} value={dieCount} onChange={(e) => setDieCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
        </label>
        <label className="field">
          <span>Bonif. extra</span>
          <input type="number" min={-999} max={999} value={extra} onChange={(e) => setExtra(Math.trunc(Number(e.target.value) || 0))} />
        </label>
      </div>
      <label className="field">
        <span>Acción (opcional)</span>
        <input value={action} maxLength={80} onChange={(e) => setAction(e.target.value)} placeholder="Ej.: Regate uno contra uno" />
      </label>
      <div className="formula-preview">
        <span>
          {dieCount}d{dieSides} {formatBonus(mod)} <small>mod. {attribute}</small> {formatBonus(prof)} <small>competencia{skillId && !prof ? ' (no posee la Skill)' : ''}</small> {formatBonus(extra)} <small>bonif.</small>
        </span>
      </div>
      <button className="btn btn-gold btn-block" disabled={busy || !c} onClick={() => void roll()}>
        Tirar
      </button>
    </div>
  );
}
