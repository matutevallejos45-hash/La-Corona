/**
 * Importador del JSON que descarga el creador de fichas Blue Lock 5e.
 *
 * Formato real verificado en el código fuente del creador
 * (src/services/exportJson.ts y src/domain/character.ts, schemaVersion 1):
 *
 * {
 *   "format": "bluelock-5e-character",
 *   "exportedAt": "ISO-8601",
 *   "character": {
 *     "schemaVersion": 1,
 *     "nombre": string, "apellido": string, "edad": number | null,
 *     "nivel": 1..20, "ego": number,
 *     "rolls": [{ "id": string, "dice": [d10,d10,d10], "droppedIndex": 0..2, "total": number }] × 6,
 *     "assignment": { SPEED: rollId, DEFENSE: rollId, ... },
 *     "adjustments": { SPEED: number, ... },
 *     "levelUps": [{ "level": 2..20, "points": { SPEED: number, ... }, "skill"?: skillId }] (opcional; "skill" se ignora: cuenta "skills"),
 *     "trainings": [{ "points": { SPEED: 0..8, ... } (1 o 2 estadísticas), "maestro": string, "date": "AAAA-MM-DD" }] (opcional),
 *     "skills": [skillId] (máx. 3; 4 desde el nivel 4),
 *     "narrative": { historia, gustos, disgustos, conexiones, objetivos, arma },
 *     "completed": boolean
 *   },
 *   "calculado": { ... solo lectura, NO se usa: se recalcula aquí ... }
 * }
 *
 * El valor de cada atributo = total de la tirada asignada + puntos de subida de nivel + entrenamientos + ajuste,
 * limitado a 0–100 (igual que statValue() del creador).
 * El JSON no contiene imagen ni avatar.
 */
import { ATTRIBUTES, NARRATIVE_FIELDS, maxSkillsFor, SKILLS_BY_ID, type Attribute, type NarrativeKey } from '../constants/game';
import { clampLevel, clampStat, type StatValues } from '../rules';

export const CREATOR_FORMAT = 'bluelock-5e-character';
export const SUPPORTED_SCHEMA_VERSIONS = [1];
export const MAX_IMPORT_BYTES = 200 * 1024;
const MAX_TEXT = 20000;
const MAX_NAME = 80;
/**
 * Puntos que da cada subida de nivel en el creador (LEVEL_RULES de src/domain/progression.ts).
 * Si el máster habilita un nivel nuevo en el creador, agregalo acá con sus puntos.
 */
export const LEVEL_UP_POINTS: Readonly<Record<number, number>> = { 2: 10, 3: 12, 4: 12 };
/** Niveles que todavía no están en la tabla: tope generoso (solo para frenar archivos manipulados). */
const UNKNOWN_LEVEL_MAX_POINTS = 20;
export const levelUpPoints = (level: number) => Math.max(10, LEVEL_UP_POINTS[level] ?? UNKNOWN_LEVEL_MAX_POINTS);
/** Entrenamiento: hasta 8 puntos en 1 o 2 estadísticas (TRAINING_POINTS / TRAINING_STAT_COUNT). */
export const TRAINING_POINTS = 8;
export const TRAINING_STAT_COUNT = 2;
const MAX_TRAININGS = 200;

export interface StatRoll {
  id: string;
  dice: [number, number, number];
  droppedIndex: number;
  total: number;
}

export interface StatDetail {
  base: number;
  /** Puntos ganados al subir de nivel (levelUps). */
  growth: number;
  /** Puntos ganados con entrenamientos (trainings). */
  training?: number;
  adjustment: number;
  value: number;
}

/** Datos del personaje tal como el tablero los usa, derivados del JSON. */
export interface ImportedCharacter {
  sourceVersion: number;
  name: string;
  surname: string;
  age: number | null;
  level: number;
  ego: number;
  stats: StatValues;
  statDetails: Record<Attribute, StatDetail>;
  skills: string[];
  story: string;
  likes: string;
  dislikes: string;
  connections: string;
  goals: string;
  weapon: string;
  completed: boolean;
}

export type ImportResult =
  | { ok: true; character: ImportedCharacter; warnings: string[]; source: Record<string, unknown> }
  | { ok: false; errors: string[] };

function lowestIndex(dice: readonly number[]): number {
  let idx = 0;
  dice.forEach((d, i) => {
    if (d <= dice[idx]) idx = i;
  });
  return idx;
}

/** Mismo criterio que el creador: 3d10, se descarta el menor, (a + b) × 3. */
export function isValidRoll(r: unknown): r is StatRoll {
  if (!r || typeof r !== 'object') return false;
  const roll = r as StatRoll;
  if (typeof roll.id !== 'string' || roll.id.length > 64 || !Array.isArray(roll.dice) || roll.dice.length !== 3) return false;
  if (!roll.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 10)) return false;
  const dropped = lowestIndex(roll.dice);
  const kept = roll.dice.filter((_, i) => i !== dropped);
  return roll.droppedIndex === dropped && roll.total === (kept[0] + kept[1]) * 3;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function text(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // Quita caracteres de control salvo saltos de línea y tabulaciones.
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, max);
}

/** Valida y convierte el texto de un archivo exportado. No confía en "calculado". */
export function parseCreatorJson(input: string | unknown): ImportResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (input.length > MAX_IMPORT_BYTES) return { ok: false, errors: ['El archivo es demasiado grande (máx. 200 KB).'] };
    try {
      data = JSON.parse(input);
    } catch {
      return { ok: false, errors: ['El archivo no es un JSON válido.'] };
    }
  }
  if (!isObj(data)) return { ok: false, errors: ['El JSON no contiene un objeto.'] };
  if (data.format !== CREATOR_FORMAT || !isObj(data.character)) {
    return { ok: false, errors: ['El archivo no es una ficha exportada desde el creador Blue Lock 5e (falta "format": "bluelock-5e-character").'] };
  }
  const c = data.character;
  const errors: string[] = [];
  const warnings: string[] = [];

  const version = Number(c.schemaVersion);
  if (!SUPPORTED_SCHEMA_VERSIONS.includes(version)) errors.push(`Versión de ficha no compatible (schemaVersion ${String(c.schemaVersion)}).`);

  const name = text(c.nombre, MAX_NAME).trim();
  const surname = text(c.apellido, MAX_NAME).trim();
  if (!name) errors.push('La ficha no tiene nombre.');

  let age: number | null = null;
  if (c.edad !== null && c.edad !== undefined && c.edad !== '') {
    const n = Number(c.edad);
    if (!Number.isFinite(n) || n < 0 || n > 200) errors.push('La edad no es válida.');
    else age = Math.round(n);
  }

  const nivelRaw = Number(c.nivel ?? 1);
  if (!Number.isFinite(nivelRaw) || nivelRaw < 1 || nivelRaw > 20) errors.push('El nivel debe estar entre 1 y 20.');
  const level = clampLevel(nivelRaw);

  const egoRaw = Number(c.ego ?? 1);
  if (!Number.isFinite(egoRaw) || egoRaw < 0 || egoRaw > 999) errors.push('El EGO no es válido.');
  const ego = Number.isFinite(egoRaw) ? Math.round(egoRaw) : 1;

  const rolls = Array.isArray(c.rolls) ? c.rolls : [];
  if (rolls.length !== 6) errors.push('La ficha debe tener exactamente 6 tiradas de estadísticas.');
  else if (!rolls.every(isValidRoll)) errors.push('Las tiradas de estadísticas no son coherentes (el archivo fue modificado a mano).');
  const rollMap = new Map((rolls as StatRoll[]).filter(isValidRoll).map((r) => [r.id, r]));

  const assignment = isObj(c.assignment) ? c.assignment : {};
  const adjustments = isObj(c.adjustments) ? c.adjustments : {};
  // Puntos de subida de nivel (fichas exportadas antes de esta función no los traen).
  const growth = Object.fromEntries(ATTRIBUTES.map((a) => [a, 0])) as Record<Attribute, number>;
  if (c.levelUps !== undefined && !Array.isArray(c.levelUps)) errors.push('Las subidas de nivel no son válidas.');
  const seenLevels = new Set<number>();
  for (const lu of Array.isArray(c.levelUps) ? c.levelUps : []) {
    const lvl = isObj(lu) ? Number(lu.level) : NaN;
    const pts = isObj(lu) && isObj(lu.points) ? lu.points : null;
    if (!Number.isInteger(lvl) || lvl < 2 || lvl > 20 || !pts) {
      errors.push('Hay una subida de nivel con datos inválidos.');
      continue;
    }
    if (lvl > level) errors.push(`Hay puntos de la subida al nivel ${lvl}, pero el personaje es nivel ${level}.`);
    if (seenLevels.has(lvl)) errors.push(`La subida al nivel ${lvl} aparece dos veces.`);
    seenLevels.add(lvl);
    let sum = 0;
    for (const a of ATTRIBUTES) {
      const n = Number(pts[a] ?? 0);
      if (!Number.isInteger(n) || n < 0) {
        errors.push(`Los puntos de ${a} en la subida al nivel ${lvl} no son válidos.`);
        continue;
      }
      growth[a] += n;
      sum += n;
    }
    // Las fichas viejas daban 10 puntos por nivel; el creador las sigue aceptando.
    const max = levelUpPoints(lvl);
    if (sum > max) errors.push(`La subida al nivel ${lvl} reparte ${sum} puntos (máximo ${max}).`);
  }

  // Entrenamientos: pueden pasar el límite del nivel; el valor final igual queda en 0–100.
  const training = Object.fromEntries(ATTRIBUTES.map((a) => [a, 0])) as Record<Attribute, number>;
  if (c.trainings !== undefined && !Array.isArray(c.trainings)) errors.push('Los entrenamientos no son válidos.');
  const trainings = Array.isArray(c.trainings) ? c.trainings : [];
  if (trainings.length > MAX_TRAININGS) errors.push(`Demasiados entrenamientos (máximo ${MAX_TRAININGS}).`);
  trainings.slice(0, MAX_TRAININGS).forEach((t, i) => {
    const pts = isObj(t) && isObj(t.points) ? t.points : null;
    if (!pts) {
      errors.push(`El entrenamiento ${i + 1} no tiene puntos válidos.`);
      return;
    }
    let used = 0;
    for (const a of ATTRIBUTES) {
      const n = Number(pts[a] ?? 0);
      if (!Number.isInteger(n) || n < 0 || n > TRAINING_POINTS) {
        errors.push(`El entrenamiento ${i + 1} da ${String(pts[a]).slice(0, 10)} puntos a ${a} (máximo ${TRAINING_POINTS}).`);
        continue;
      }
      if (n > 0) used++;
      training[a] += n;
    }
    if (used > TRAINING_STAT_COUNT) errors.push(`El entrenamiento ${i + 1} sube ${used} estadísticas (máximo ${TRAINING_STAT_COUNT}).`);
  });

  const used = new Set<string>();
  const stats = {} as StatValues;
  const statDetails = {} as Record<Attribute, StatDetail>;
  for (const a of ATTRIBUTES) {
    const id = assignment[a];
    const roll = typeof id === 'string' ? rollMap.get(id) : undefined;
    if (!roll) {
      errors.push(`El atributo ${a} no tiene una tirada asignada.`);
      continue;
    }
    if (used.has(roll.id)) errors.push(`La tirada de ${a} está usada dos veces.`);
    used.add(roll.id);
    const adjRaw = adjustments[a] ?? 0;
    const adj = Number(adjRaw);
    if (!Number.isFinite(adj)) errors.push(`El ajuste de ${a} no es un número.`);
    const adjustment = Number.isFinite(adj) ? Math.round(adj) : 0;
    const value = clampStat(roll.total + growth[a] + training[a] + adjustment);
    stats[a] = value;
    statDetails[a] = { base: roll.total, growth: growth[a], training: training[a], adjustment: value - roll.total - growth[a] - training[a], value };
  }

  const skillsRaw = Array.isArray(c.skills) ? c.skills : [];
  const skills: string[] = [];
  for (const s of skillsRaw) {
    if (typeof s !== 'string' || !SKILLS_BY_ID.has(s)) {
      errors.push(`Skill desconocida: ${String(s).slice(0, 40)}.`);
      continue;
    }
    if (!skills.includes(s)) skills.push(s);
  }
  const maxSkills = maxSkillsFor(level);
  if (skills.length > maxSkills) errors.push(`Máximo ${maxSkills} Skills en nivel ${level} (la ficha tiene ${skills.length}).`);

  const narrative = isObj(c.narrative) ? c.narrative : {};
  const nar = {} as Record<NarrativeKey, string>;
  for (const f of NARRATIVE_FIELDS) nar[f.key] = text(narrative[f.key], MAX_TEXT);

  if (c.completed !== true) warnings.push('La ficha no está marcada como finalizada en el creador.');

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    warnings,
    source: data,
    character: {
      sourceVersion: version,
      name,
      surname,
      age,
      level,
      ego,
      stats,
      statDetails,
      skills,
      story: nar.historia,
      likes: nar.gustos,
      dislikes: nar.disgustos,
      connections: nar.conexiones,
      goals: nar.objetivos,
      weapon: nar.arma,
      completed: c.completed === true,
    },
  };
}
