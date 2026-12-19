import { DICE_SIDES, MAX_ABS_BONUS, MAX_DICE_PER_ROLL } from '../constants/game';

export interface DiceTerm {
  count: number;
  sides: number;
  sign: 1 | -1;
}

export interface ParsedFormula {
  dice: DiceTerm[];
  constant: number;
  /** Fórmula normalizada, p. ej. "3d10+2". */
  normalized: string;
}

/**
 * Analiza fórmulas como "2d6+3", "3d10-2", "1d20+1d4+2" o "d100".
 * Solo se permiten los dados del panel (d4, d6, d8, d10, d12, d20, d100).
 */
export function parseFormula(input: string): { ok: true; formula: ParsedFormula } | { ok: false; error: string } {
  const src = String(input ?? '').toLowerCase().replace(/\s+/g, '');
  if (!src) return { ok: false, error: 'Escribe una fórmula, por ejemplo 2d6+3.' };
  if (src.length > 80) return { ok: false, error: 'La fórmula es demasiado larga.' };
  if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(src)) return { ok: false, error: 'Fórmula no válida. Ejemplos: 1d20+3, 2d6+3, 3d10-2.' };
  const terms = src.match(/[+-]?(\d*d\d+|\d+)/g) ?? [];
  const dice: DiceTerm[] = [];
  let constant = 0;
  let total = 0;
  for (const t of terms) {
    const sign: 1 | -1 = t.startsWith('-') ? -1 : 1;
    const body = t.replace(/^[+-]/, '');
    if (body.includes('d')) {
      const [c, s] = body.split('d');
      const count = c === '' ? 1 : Number(c);
      const sides = Number(s);
      if (!(DICE_SIDES as readonly number[]).includes(sides)) return { ok: false, error: `Dado no disponible: d${sides}. Usa d4, d6, d8, d10, d12, d20 o d100.` };
      if (!Number.isInteger(count) || count < 1) return { ok: false, error: 'La cantidad de dados debe ser al menos 1.' };
      total += count;
      dice.push({ count, sides, sign });
    } else {
      constant += sign * Number(body);
    }
  }
  if (!dice.length) return { ok: false, error: 'La fórmula debe incluir al menos un dado.' };
  if (total > MAX_DICE_PER_ROLL) return { ok: false, error: `Máximo ${MAX_DICE_PER_ROLL} dados por tirada.` };
  if (Math.abs(constant) > MAX_ABS_BONUS) return { ok: false, error: 'El modificador es demasiado grande.' };
  return { ok: true, formula: { dice, constant, normalized: formatFormula(dice, constant) } };
}

export function formatFormula(dice: DiceTerm[], constant: number): string {
  let out = '';
  dice.forEach((d, i) => {
    out += (d.sign < 0 ? '-' : i === 0 ? '' : '+') + `${d.count}d${d.sides}`;
  });
  if (constant) out += constant > 0 ? `+${constant}` : `${constant}`;
  return out;
}
