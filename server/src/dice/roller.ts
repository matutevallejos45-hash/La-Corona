import { randomInt } from 'node:crypto';
import {
  SKILLS_BY_ID,
  formatFormula,
  modifierFor,
  parseFormula,
  proficiencyBonus,
  type Attribute,
  type CharacterView,
  type DiceTerm,
} from '@shared/index';

/** Dado justo con el generador criptográfico del servidor. */
export function rollDie(sides: number): number {
  return randomInt(1, sides + 1);
}

export interface RollOutcome {
  formula: string;
  dice: { sides: number; sign: 1 | -1; results: number[] }[];
  modifier: number;
  proficiency: number;
  extraBonus: number;
  total: number;
  attribute: Attribute | null;
  skillId: string | null;
  action: string;
}

function rollTerms(terms: DiceTerm[]) {
  const dice = terms.map((t) => ({ sides: t.sides, sign: t.sign, results: Array.from({ length: t.count }, () => rollDie(t.sides)) }));
  const sum = dice.reduce((acc, d) => acc + d.sign * d.results.reduce((a, b) => a + b, 0), 0);
  return { dice, sum };
}

export class RollError extends Error {}

/** Tirada manual: fórmula + bonificación adicional. */
export function manualRoll(formulaText: string, extraBonus: number, action: string): RollOutcome {
  const parsed = parseFormula(formulaText);
  if (!parsed.ok) throw new RollError(parsed.error);
  const { dice, sum } = rollTerms(parsed.formula.dice);
  const f = parsed.formula;
  return {
    formula: extraBonus ? formatFormula(f.dice, f.constant + extraBonus) : f.normalized,
    dice,
    modifier: f.constant,
    proficiency: 0,
    extraBonus,
    total: sum + f.constant + extraBonus,
    attribute: null,
    skillId: null,
    action: action.trim() || 'Tirada manual',
  };
}

/**
 * Tirada de personaje:
 * total = dados + modificador del atributo + competencia (si posee la Skill) + bonificación adicional.
 * Las estadísticas salen del estado del servidor, nunca del cliente.
 */
export function characterRoll(
  c: CharacterView,
  attribute: Attribute,
  skillId: string | null,
  dieSides: number,
  dieCount: number,
  extraBonus: number,
  action: string,
): RollOutcome {
  const skill = skillId ? SKILLS_BY_ID.get(skillId) : undefined;
  if (skillId && !skill) throw new RollError('Skill desconocida.');
  if (skill && skill.attribute !== attribute) throw new RollError(`La Skill ${skill.name} pertenece a ${skill.attribute}, no a ${attribute}.`);
  const modifier = modifierFor(c.stats[attribute]);
  const proficiency = skill && c.skills.includes(skill.id) ? proficiencyBonus(c.level) : 0;
  const { dice, sum } = rollTerms([{ count: dieCount, sides: dieSides, sign: 1 }]);
  const constant = modifier + proficiency + extraBonus;
  return {
    formula: formatFormula([{ count: dieCount, sides: dieSides, sign: 1 }], constant),
    dice,
    modifier,
    proficiency,
    extraBonus,
    total: sum + constant,
    attribute,
    skillId: skill?.id ?? null,
    action: action.trim() || (skill ? skill.name : attribute),
  };
}
