import { SKILLS_BY_ID, formatBonus, type DiceRollView } from '@shared/index';

const time = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function RollCard({ r, highlight = false }: { r: DiceRollView; highlight?: boolean }) {
  const isCharacter = !!r.characterId || !!r.attribute;
  const crit = r.dice.length === 1 && r.dice[0].sides === 20 && r.dice[0].results.length === 1 ? r.dice[0].results[0] : null;
  return (
    <article className={`roll-card ${highlight ? 'hl' : ''} ${crit === 20 ? 'nat20' : crit === 1 ? 'nat1' : ''}`}>
      <header>
        <b>{r.participantName}</b>
        {r.characterName && <span className="muted"> · {r.characterName}</span>}
        <time className="muted">{time(r.createdAt)}</time>
      </header>
      <div className="roll-body">
        <div className="roll-info">
          <p className="roll-action">{r.action}</p>
          <p className="roll-formula">{r.formula}</p>
          <p className="roll-dice">
            {r.dice.map((d, i) => (
              <span key={i}>
                {d.sign < 0 ? '−' : ''}d{d.sides}: [{d.results.join(', ')}]
              </span>
            ))}
          </p>
          <p className="roll-mods">
            {isCharacter ? (
              <>
                {r.attribute} {formatBonus(r.modifier)} · Competencia {formatBonus(r.proficiency)}
                {r.skillId ? ` (${SKILLS_BY_ID.get(r.skillId)?.name ?? r.skillId})` : ''} · Bonif. {formatBonus(r.extraBonus)}
              </>
            ) : (
              <>
                Mod. {formatBonus(r.modifier)} · Bonif. {formatBonus(r.extraBonus)}
              </>
            )}
          </p>
        </div>
        <div className="roll-total">{r.total}</div>
      </div>
    </article>
  );
}
