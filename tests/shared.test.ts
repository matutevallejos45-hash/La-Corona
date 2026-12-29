import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { modifierFor, parseCreatorJson, parseFormula, proficiencyBonus, rankFor, SKILLS } from '@shared/index';

const samuel = readFileSync(new URL('./fixtures/samuel.json', import.meta.url), 'utf8');
// Exportado con el código real del creador después de dos subidas de nivel (3 → 5).
const samuelLvl = readFileSync(new URL('./fixtures/samuel-levelup.json', import.meta.url), 'utf8');
// Creador actual: nivel 1 → 3 (10 + 12 puntos) y 3 entrenamientos (DRIBBLE pasa el límite de 80).
const samuelTrain = readFileSync(new URL('./fixtures/samuel-entrenado.json', import.meta.url), 'utf8');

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

describe('subidas de nivel del creador (levelUps)', () => {
  it('suma los puntos de nivel igual que el creador', () => {
    const r = parseCreatorJson(samuelLvl);
    if (!r.ok) throw new Error(r.errors.join(' '));
    expect(r.character.level).toBe(5);
    expect(r.character.stats).toEqual({ SPEED: 45, DEFENSE: 45, PASS: 51, DRIBBLE: 59, SHOOT: 43, OFFENSE: 45 });
    expect(r.character.statDetails.SPEED).toEqual({ base: 39, growth: 6, training: 0, adjustment: 0, value: 45 });
    // Coincide con la sección "calculado" que exporta el creador.
    const calc = JSON.parse(samuelLvl).calculado.estadisticas;
    for (const [a, v] of Object.entries(r.character.stats)) expect(v).toBe(calc[a].valor);
  });
  it('las fichas viejas sin levelUps siguen funcionando', () => {
    const d = JSON.parse(samuel);
    delete d.character.levelUps;
    expect(parseCreatorJson(JSON.stringify(d)).ok).toBe(true);
  });
  it('rechaza subidas manipuladas', () => {
    const bad = (f: (c: any) => void) => {
      const d = JSON.parse(samuelLvl);
      f(d.character);
      return parseCreatorJson(JSON.stringify(d)).ok;
    };
    expect(bad((c) => (c.levelUps[0].points.SPEED = 30))).toBe(false); // más de 10 puntos
    expect(bad((c) => (c.levelUps[0].points.SPEED = -2))).toBe(false);
    expect(bad((c) => (c.levelUps[1].level = 9))).toBe(false); // nivel mayor al del personaje
    expect(bad((c) => (c.levelUps[1].level = c.levelUps[0].level))).toBe(false); // repetida
    expect(bad((c) => (c.levelUps = 'x'))).toBe(false);
  });
});

describe('nivel 3 con 12 puntos y entrenamientos', () => {
  it('acepta la subida de 12 puntos y suma los entrenamientos igual que el creador', () => {
    const r = parseCreatorJson(samuelTrain);
    if (!r.ok) throw new Error(r.errors.join(' '));
    expect(r.character.level).toBe(3);
    const calc = JSON.parse(samuelTrain).calculado.estadisticas;
    for (const [a, v] of Object.entries(r.character.stats)) expect(v).toBe(calc[a].valor);
    expect(r.character.stats.DRIBBLE).toBe(88);
    expect(r.character.statDetails.DRIBBLE).toMatchObject({ growth: 9, training: 24, value: 88 });
  });
  it('rechaza entrenamientos o subidas manipulados', () => {
    const bad = (f: (c: any) => void) => {
      const d = JSON.parse(samuelTrain);
      f(d.character);
      return parseCreatorJson(JSON.stringify(d)).ok;
    };
    expect(bad((c) => (c.trainings[0].points.DRIBBLE = 9))).toBe(false); // más de 8
    expect(bad((c) => (c.trainings[0].points.SPEED = 4))).toBe(false); // 3 estadísticas
    expect(bad((c) => (c.trainings[0].points.SHOOT = -1))).toBe(false);
    expect(bad((c) => (c.trainings = {}))).toBe(false);
    expect(bad((c) => (c.levelUps[1].points.OFFENSE = 1))).toBe(false); // 13 puntos en nivel 3
    expect(bad((c) => (c.levelUps[0].points.OFFENSE = 1))).toBe(false); // 11 puntos en nivel 2
    // Sin el entrenamiento, el valor baja: los puntos se cuentan de verdad.
    const d = JSON.parse(samuelTrain);
    d.character.trainings = [];
    const r = parseCreatorJson(JSON.stringify(d));
    expect(r.ok && r.character.stats.DRIBBLE).toBe(64);
  });
});

describe('nivel 4: 12 puntos y una competencia más', () => {
  const lvl4 = (f?: (c: any) => void) => {
    const d = JSON.parse(samuelTrain);
    d.character.nivel = 4;
    d.character.levelUps.push({ level: 4, points: { SPEED: 4, DEFENSE: 4, PASS: 0, DRIBBLE: 0, SHOOT: 4, OFFENSE: 0 }, skill: 'pase-corto' });
    d.character.skills = [...d.character.skills, SKILLS.find((k) => !d.character.skills.includes(k.id))!.id];
    f?.(d.character);
    return parseCreatorJson(JSON.stringify(d));
  };
  it('acepta nivel 4 con 12 puntos y 4 Skills (ignora el campo "skill" de la subida)', () => {
    const r = lvl4();
    if (!r.ok) throw new Error(r.errors.join(' '));
    expect(r.character.level).toBe(4);
    expect(r.character.skills).toHaveLength(4);
    expect(r.character.stats.SPEED).toBe(48 + 4);
  });
  it('nivel 3 sigue con máximo 3 Skills; nivel 4 no pasa de 4 ni de 12 puntos', () => {
    const d = JSON.parse(samuelTrain);
    d.character.skills.push(SKILLS.find((k) => !d.character.skills.includes(k.id))!.id);
    expect(parseCreatorJson(JSON.stringify(d)).ok).toBe(false);
    expect(lvl4((c) => c.skills.push(SKILLS.find((k) => !c.skills.includes(k.id))!.id)).ok).toBe(false);
    expect(lvl4((c) => (c.levelUps[2].points.OFFENSE = 1)).ok).toBe(false);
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
