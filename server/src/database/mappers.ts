import type { BoardToken, Category, Character, DiceRoll, Goal, RoomParticipant, Sanction } from '@prisma/client';
import type { SanctionView } from '@shared/index';
import {
  DEFAULT_FIELD,
  DEFAULT_ROOM_SETTINGS,
  PERMISSION_KEYS,
  type BallState,
  type CharacterView,
  type DiceRollView,
  type Drawing,
  type FieldSettings,
  type Marker,
  type RoomSettings,
  type TokenView,
} from '@shared/index';

export function toCharacterView(c: Character): CharacterView {
  const stats = c.stats as unknown as { stats: CharacterView['stats']; details: CharacterView['statDetails'] };
  return {
    id: c.id,
    ownerParticipantId: c.ownerParticipantId,
    sourceVersion: c.sourceVersion,
    name: c.name,
    surname: c.surname,
    age: c.age,
    level: c.level,
    ego: c.ego,
    stats: stats.stats,
    statDetails: stats.details,
    skills: c.skills,
    story: c.story,
    likes: c.likes,
    dislikes: c.dislikes,
    connections: c.connections,
    goals: c.goals,
    weapon: c.weapon,
    avatarUrl: c.avatarUrl,
    categoryId: c.categoryId,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function toTokenView(t: BoardToken): TokenView {
  return { id: t.id, characterId: t.characterId, x: t.x, y: t.y, size: t.size, visible: t.visible };
}

/**
 * Crítico según el dado NATURAL (no el total): solo si la tirada tiene exactamente un d20
 * que suma (p. ej. 1d20+mod o 1d20+1d4). Se calcula en el servidor.
 */
export function criticalOf(dice: DiceRollView['dice']): DiceRollView['critical'] {
  const d20 = dice.filter((d) => d.sides === 20 && d.sign === 1).flatMap((d) => d.results);
  const negD20 = dice.some((d) => d.sides === 20 && d.sign === -1);
  if (d20.length !== 1 || negD20) return null;
  return d20[0] === 20 ? 'nat20' : d20[0] === 1 ? 'nat1' : null;
}

export function toRollView(r: DiceRoll): DiceRollView {
  const dice = r.individualResults as unknown as DiceRollView['dice'];
  return {
    id: r.id,
    participantId: r.participantId,
    participantName: r.participantName,
    characterId: r.characterId,
    characterName: r.characterName,
    action: r.action,
    formula: r.formula,
    dice,
    attribute: (r.attribute as DiceRollView['attribute']) ?? null,
    skillId: r.skillId,
    modifier: r.modifier,
    proficiency: r.proficiency,
    extraBonus: r.extraBonus,
    total: r.total,
    critical: criticalOf(dice),
    createdAt: r.createdAt.toISOString(),
  };
}

export function readSettings(raw: unknown): RoomSettings {
  const s = (raw ?? {}) as Partial<RoomSettings>;
  const permissions = { ...DEFAULT_ROOM_SETTINGS.permissions };
  for (const k of PERMISSION_KEYS) if (typeof s.permissions?.[k] === 'boolean') permissions[k] = s.permissions[k];
  return { permissions, lockCharacterUpdates: !!s.lockCharacterUpdates };
}

export function readField(raw: unknown): FieldSettings {
  return { ...DEFAULT_FIELD, ...((raw ?? {}) as Partial<FieldSettings>) };
}

export function readBall(raw: unknown): BallState {
  const b = (raw ?? {}) as Partial<BallState>;
  return { x: typeof b.x === 'number' ? b.x : 0.5, y: typeof b.y === 'number' ? b.y : 0.5, visible: b.visible !== false };
}

export const readMarkers = (raw: unknown): Marker[] => (Array.isArray(raw) ? (raw as Marker[]) : []);
export const readDrawings = (raw: unknown): Drawing[] => (Array.isArray(raw) ? (raw as Drawing[]) : []);

export type ParticipantRow = RoomParticipant;

export function toCategoryView(c: Category) {
  return { id: c.id, name: c.name, sortOrder: c.sortOrder };
}

export function toSanctionView(s: Sanction): SanctionView {
  return {
    id: s.id,
    characterId: s.characterId,
    characterName: s.characterName,
    ownerParticipantId: s.ownerParticipantId,
    ownerName: s.ownerName,
    type: s.type,
    reason: s.reason,
    dmParticipantId: s.dmParticipantId,
    causeId: s.causeId,
    createdAt: s.createdAt.toISOString(),
    revokedAt: s.revokedAt?.toISOString() ?? null,
    revokedById: s.revokedById,
    revokeNote: s.revokeNote,
  };
}

export function toGoalView(g: Goal) {
  return { id: g.id, team: g.team, scorerCharacterId: g.scorerCharacterId, scorerName: g.scorerName, assistCharacterId: g.assistCharacterId, assistName: g.assistName, createdAt: g.createdAt.toISOString() };
}
