import { z } from 'zod';
import { ATTRIBUTES, DICE_SIDES, MAX_ABS_BONUS, MAX_DICE_PER_ROLL } from '../constants/game';
import { FIELD_LIMITS } from '../constants/field';
import { PERMISSION_KEYS } from '../constants/permissions';
import { DRAWING_KINDS, MARKER_KINDS } from '../types/state';

export const coord = z.number().finite().min(0).max(1);
export const id = z.string().min(1).max(64);
/** Cada acción del cliente lleva un id único para no procesarla dos veces. */
export const actionId = z.string().min(8).max(64);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const displayNameSchema = z
  .string()
  .transform((s) => s.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1, 'Escribe un nombre.').max(32, 'Máximo 32 caracteres.'));

export const createRoomSchema = z.object({
  roomName: z.string().transform((s) => s.trim()).pipe(z.string().min(1, 'Escribe el nombre de la partida.').max(60)),
  displayName: displayNameSchema,
});
export const joinRoomSchema = z.object({ displayName: displayNameSchema });
export const recoverSchema = z.object({ adminKey: z.string().min(20).max(200) });

const base = { actionId };

export const schemas = {
  tokenPlace: z.object({ ...base, characterId: id, x: coord, y: coord }),
  tokenRemove: z.object({ ...base, tokenId: id }),
  tokenGrab: z.object({ tokenId: id }),
  tokenMove: z.object({ tokenId: id, x: coord, y: coord }),
  tokenDrop: z.object({ ...base, tokenId: id, x: coord, y: coord }),
  tokenResize: z.object({ ...base, tokenId: id, size: z.number().finite().min(0.5).max(3) }),
  ballMove: z.object({ x: coord, y: coord }),
  ballDrop: z.object({ ...base, x: coord, y: coord, visible: z.boolean().optional() }),
  ballVisibility: z.object({ ...base, visible: z.boolean() }),
  markerAdd: z.object({
    ...base,
    kind: z.enum(MARKER_KINDS),
    x: coord,
    y: coord,
    label: z.string().max(40).default(''),
    color: color.default('#ffcc00'),
    radius: z.number().finite().min(0.5).max(30).default(4),
  }),
  markerUpdate: z.object({
    ...base,
    markerId: id,
    x: coord.optional(),
    y: coord.optional(),
    label: z.string().max(40).optional(),
    color: color.optional(),
    radius: z.number().finite().min(0.5).max(30).optional(),
    kind: z.enum(MARKER_KINDS).optional(),
  }),
  markerRemove: z.object({ ...base, markerId: id }),
  drawingAdd: z.object({
    ...base,
    kind: z.enum(DRAWING_KINDS),
    points: z.array(z.tuple([coord, coord])).min(2).max(400),
    color: color,
    width: z.number().finite().min(0.1).max(3),
  }),
  drawingRemove: z.object({ ...base, drawingId: id }),
  drawingClear: z.object({ ...base }),
  manualRoll: z.object({
    ...base,
    formula: z.string().min(1).max(80),
    extraBonus: z.number().int().min(-MAX_ABS_BONUS).max(MAX_ABS_BONUS).default(0),
    action: z.string().max(80).default(''),
  }),
  characterRoll: z.object({
    ...base,
    characterId: id,
    attribute: z.enum(ATTRIBUTES),
    skillId: z.string().max(64).nullable().default(null),
    dieSides: z.number().int().refine((n) => (DICE_SIDES as readonly number[]).includes(n), 'Dado no disponible'),
    dieCount: z.number().int().min(1).max(MAX_DICE_PER_ROLL).default(1),
    extraBonus: z.number().int().min(-MAX_ABS_BONUS).max(MAX_ABS_BONUS).default(0),
    action: z.string().max(80).default(''),
  }),
  historyClear: z.object({ ...base }),
  characterImport: z.object({ ...base, json: z.string().max(200 * 1024), replaceCharacterId: id.nullable().default(null) }),
  characterDelete: z.object({ ...base, characterId: id }),
  characterReassign: z.object({ ...base, characterId: id, participantId: id.nullable() }),
  permissionsUpdate: z.object({ ...base, permissions: z.object(Object.fromEntries(PERMISSION_KEYS.map((k) => [k, z.boolean()])) as Record<(typeof PERMISSION_KEYS)[number], z.ZodBoolean>).partial() }),
  settingsUpdate: z.object({ ...base, lockCharacterUpdates: z.boolean().optional() }),
  fieldUpdate: z.object({
    ...base,
    field: z
      .object({
        length: z.number().finite().min(FIELD_LIMITS.minLength).max(FIELD_LIMITS.maxLength),
        width: z.number().finite().min(FIELD_LIMITS.minWidth).max(FIELD_LIMITS.maxWidth),
        visualScale: z.number().finite().min(0.5).max(2),
        lineColor: color,
        lineWidth: z.number().finite().min(0.05).max(1),
        grassColor: color,
        stripes: z.boolean(),
        showAreas: z.boolean(),
        tokenRadius: z.number().finite().min(0.6).max(5),
      })
      .partial(),
  }),
  roomStatus: z.object({ ...base, status: z.enum(['OPEN', 'LOCKED', 'CLOSED']) }),
  roomRename: z.object({ ...base, name: z.string().transform((s) => s.trim()).pipe(z.string().min(1).max(60)) }),
  participantKick: z.object({ ...base, participantId: id }),
  snapshotSave: z.object({ ...base, label: z.string().max(60).default('') }),
  snapshotLoad: z.object({ ...base, snapshotId: id }),
  snapshotDelete: z.object({ ...base, snapshotId: id }),
  manualSave: z.object({ ...base }),
  scoreTeams: z.object({
    ...base,
    homeName: z.string().transform((s) => s.trim()).pipe(z.string().min(1, 'Escribe el nombre del equipo.').max(30)),
    awayName: z.string().transform((s) => s.trim()).pipe(z.string().min(1, 'Escribe el nombre del equipo.').max(30)),
  }),
  goalAdd: z.object({ ...base, team: z.enum(['HOME', 'AWAY']), scorerCharacterId: id.nullable().default(null), scorerName: z.string().max(80).default(''), assistCharacterId: id.nullable().default(null), assistName: z.string().max(80).default('') }),
  goalUpdate: z.object({ ...base, goalId: id, team: z.enum(['HOME', 'AWAY']), scorerCharacterId: id.nullable().default(null), scorerName: z.string().max(80).default(''), assistCharacterId: id.nullable().default(null), assistName: z.string().max(80).default('') }),
  goalRemove: z.object({ ...base, goalId: id }),
  categoryCreate: z.object({ ...base, name: z.string().transform((s) => s.trim()).pipe(z.string().min(1, 'Escribe un nombre.').max(40)) }),
  categoryRename: z.object({ ...base, categoryId: id, name: z.string().transform((s) => s.trim()).pipe(z.string().min(1, 'Escribe un nombre.').max(40)) }),
  categoryDelete: z.object({ ...base, categoryId: id }),
  categoryReorder: z.object({ ...base, order: z.array(id).max(100) }),
  characterCategory: z.object({ ...base, characterId: id, categoryId: id.nullable() }),
  traceDraw: z.object({ traceId: z.string().min(4).max(40), points: z.array(z.tuple([coord, coord])).min(1).max(60), color: color.default('#5cc8ff') }),
  traceEnd: z.object({ traceId: z.string().min(4).max(40) }),
  cardGive: z.object({ ...base, characterId: id, kind: z.enum(['YELLOW', 'RED']), reason: z.string().trim().max(200).default('') }),
  cardRevoke: z.object({ ...base, sanctionId: id, note: z.string().trim().max(200).default('') }),
  cardClearAll: z.object({ ...base }),
  cardClearHistory: z.object({ ...base, characterId: id }),
  soundPlay: z.object({ ...base, effect: z.enum(['whistle', 'goal']) }),
};

export type Schemas = typeof schemas;
export type Payload<K extends keyof Schemas> = z.input<Schemas[K]>;
export type Parsed<K extends keyof Schemas> = z.output<Schemas[K]>;
