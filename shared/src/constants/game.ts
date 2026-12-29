/**
 * Constantes del sistema de La Corona. Copiadas del creador de fichas
 * Blue Lock 5e (src/domain/*): mismos atributos, mismo orden, mismas Skills
 * y mismos ids. No añadir ni reasignar Skills aquí.
 */
export const ATTRIBUTES = ['SPEED', 'DEFENSE', 'PASS', 'DRIBBLE', 'SHOOT', 'OFFENSE'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];

export const STAT_MIN = 0;
export const STAT_MAX = 100;
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 20;
export const MAX_PROFICIENT_SKILLS = 3;
/** Niveles que dan una competencia (Skill) extra en el creador. Nivel 4: +1 (total 4). */
export const EXTRA_SKILL_LEVELS: readonly number[] = [4];
export const maxSkillsFor = (level: number) => MAX_PROFICIENT_SKILLS + EXTRA_SKILL_LEVELS.filter((l) => level >= l).length;

export interface SkillDef {
  id: string;
  name: string;
  attribute: Attribute;
}

const RAW: Record<Attribute, string[]> = {
  SPEED: ['Aceleración', 'Velocidad máxima', 'Cambio de dirección', 'Explosividad'],
  DEFENSE: ['Marcaje', 'Recuperación de balón', 'Intercepción', 'Bloqueo', 'Entrada defensiva'],
  PASS: ['Pase corto', 'Pase largo', 'Pase filtrado', 'Centros', 'Pase de primera intención'],
  DRIBBLE: ['Control de balón', 'Regate uno contra uno', 'Fintas', 'Conducción', 'Protección del balón'],
  SHOOT: ['Potencia de disparo', 'Precisión', 'Definición', 'Voleas', 'Remates de cabeza'],
  OFFENSE: ['Posicionamiento', 'Desmarque', 'Lectura de espacios', 'Anticipación', 'Instinto goleador'],
};

/** Mismo algoritmo de id que el creador (slug sin acentos). */
export function skillSlug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export const SKILLS: SkillDef[] = ATTRIBUTES.flatMap((attribute) =>
  RAW[attribute].map((name) => ({ id: skillSlug(name), name, attribute })),
);
export const SKILLS_BY_ID: ReadonlyMap<string, SkillDef> = new Map(SKILLS.map((s) => [s.id, s]));
export const SKILLS_BY_ATTRIBUTE: Record<Attribute, SkillDef[]> = Object.fromEntries(
  ATTRIBUTES.map((a) => [a, SKILLS.filter((s) => s.attribute === a)]),
) as Record<Attribute, SkillDef[]>;

/** Dados disponibles en el panel. */
export const DICE_SIDES = [100, 20, 12, 10, 8, 6, 4] as const;
export type DieSides = (typeof DICE_SIDES)[number];
export const MAX_DICE_PER_ROLL = 50;
export const MAX_ABS_BONUS = 999;

/** Campos de texto narrativo del creador, en su orden y con sus claves reales. */
export const NARRATIVE_FIELDS = [
  { key: 'historia', label: 'Historia' },
  { key: 'gustos', label: 'Gustos' },
  { key: 'disgustos', label: 'Disgustos' },
  { key: 'conexiones', label: 'Conexiones emocionales' },
  { key: 'objetivos', label: 'Cosas que quiere' },
  { key: 'arma', label: 'Arma' },
] as const;
export type NarrativeKey = (typeof NARRATIVE_FIELDS)[number]['key'];
