import type { DiceRollView } from '@shared/index';

/**
 * Texto compacto de una tirada para mostrar en pantalla:
 *   «d20: 17 + 4 = 21»  ·  «2d6: [3, 5] + d4: [2] + 2 = 12»
 * Los modificadores son todo lo que no sale de los dados (total − suma de dados),
 * así que el texto siempre cuadra con el total calculado por el servidor.
 */
export function rollLine(r: DiceRollView): { dice: string; natural: number; mods: number; total: number } {
  const natural = r.dice.reduce((s, d) => s + d.sign * d.results.reduce((a, b) => a + b, 0), 0);
  const mods = r.total - natural;
  const dice = r.dice
    .map((d, i) => {
      const sign = d.sign < 0 ? '− ' : i > 0 ? '+ ' : '';
      const label = `${d.results.length > 1 ? d.results.length : ''}d${d.sides}`;
      const vals = d.results.length === 1 ? String(d.results[0]) : `[${d.results.join(', ')}]`;
      return `${sign}${label}: ${vals}`;
    })
    .join(' ');
  return { dice, natural, mods, total: r.total };
}

export function rollSummary(r: DiceRollView): string {
  const { dice, mods, total } = rollLine(r);
  const m = mods === 0 ? '' : mods > 0 ? ` + ${mods}` : ` − ${-mods}`;
  return `${dice || r.formula}${m} = ${total}`;
}
