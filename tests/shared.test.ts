import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { modifierFor, parseCreatorJson, parseFormula, proficiencyBonus, rankFor, SKILLS } from '@shared/index';

const samuel = readFileSync(new URL('./fixtures/samuel.json', import.meta.url), 'utf8');

describe('reglas de La Corona', () => {
  it('rangos', () => {
    expect([100, 90, 89, 80, 70, 60, 50, 40, 30, 29, 0].map(rankFor)).toEqual(['S', 'S', 'A', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'G']);
  });
  it('modificadores', () => {
    expect([0, 9, 10, 19, 20, 29, 30, 39, 40, 50, 60, 70, 80, 89, 90, 100].map(modifierFor)).toEqual([-3, -3, -2, -2, -1, -1, 0, 0, 1, 2, 3, 4, 5, 5, 6, 6]);
  });
  it('competencia por nivel', () => {
    expect([1, 4, 5, 8, 9, 12, 13, 16, 17, 20].map(proficiencyBonus)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
  });
  it('mismas 29 Skills que el creador', () => {
    expect(SKILLS).toHaveLength(29);
    expect(SKILLS.find((s) => s.id === 'regate-uno-contra-uno')?.attribute).toBe('DRIBBLE');
  });
});

describe('importador del JSON del creador', () => {
  it('importa el archivo real y recalcula los valores', () => {
    const r = parseCreatorJson(samuel);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const exported = JSON.parse(samuel);
    expect(r.character.name).toBe('Samuel');
    expect(r.character.surname).toBe('Ríos');
    expect(r.character.age).toBe(17);
    expect(r.character.level).toBe(3);
    expect(r.character.ego).toBe(1);
    expect(r.character.skills).toEqual(['regate-uno-contra-uno', 'conduccion', 'definicion']);
    expect(r.character.weapon).toBe('Regate en zigzag');
    for (const [a, v] of Object.entries(exported.calculado.estadisticas) as [string, { valor: number; modificador: number }][]) {
      expect(r.character.stats[a as 'SPEED']).toBe(v.valor);
      expect(modifierFor(r.character.stats[a as 'SPEED'])).toBe(v.modificador);
    }
    expect(r.character.stats.DRIBBLE).toBe(55);
  });
  it('ignora "calculado" manipulado', () => {
    const data = JSON.parse(samuel);
    data.calculado.estadisticas.SHOOT.valor = 100;
    const r = parseCreatorJson(JSON.stringify(data));
    expect(r.ok && r.character.stats.SHOOT).not.toBe(100);
  });
  it('rechaza tiradas editadas a mano', () => {
    const data = JSON.parse(samuel);
    data.character.rolls[0].total = 99;
    const r = parseCreatorJson(JSON.stringify(data));
    expect(r.ok).toBe(false);
  });
  it('rechaza más de 3 Skills y Skills inventadas', () => {
    const data = JSON.parse(samuel);
    data.character.skills = ['marcaje', 'centros', 'fintas', 'voleas'];
    expect(parseCreatorJson(JSON.stringify(data)).ok).toBe(false);
    data.character.skills = ['super-tiro'];
    expect(parseCreatorJson(JSON.stringify(data)).ok).toBe(false);
  });
  it('rechaza archivos que no son del creador', () => {
    expect(parseCreatorJson('{"hola":1}').ok).toBe(false);
    expect(parseCreatorJson('no json').ok).toBe(false);
  });
});

describe('fórmulas de dados', () => {
  it('acepta 2d6+3, 3d10-2, d100 y combinaciones', () => {
    expect(parseFormula('2d6+3')).toMatchObject({ ok: true, formula: { constant: 3, normalized: '2d6+3' } });
    expect(parseFormula('3d10-2')).toMatchObject({ ok: true, formula: { constant: -2 } });
    expect(parseFormula('d100')).toMatchObject({ ok: true, formula: { normalized: '1d100' } });
    expect(parseFormula('1d20 + 1d4 + 2')).toMatchObject({ ok: true, formula: { normalized: '1d20+1d4+2' } });
  });
  it('rechaza dados no disponibles y abusos', () => {
    expect(parseFormula('1d7').ok).toBe(false);
    expect(parseFormula('100d6').ok).toBe(false);
    expect(parseFormula('2d6+').ok).toBe(false);
    expect(parseFormula('5').ok).toBe(false);
  });
});
