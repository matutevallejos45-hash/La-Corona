import type { BoardToken, Character, DiceRoll, RoomParticipant } from '@prisma/client';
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
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function toTokenView(t: BoardToken): TokenView {
  return { id: t.id, characterId: t.characterId, x: t.x, y: t.y, size: t.size, visible: t.visible };
}

export function toRollView(r: DiceRoll): DiceRollView {
  return {
    id: r.id,
    participantId: r.participantId,
    participantName: r.participantName,
    characterId: r.characterId,
    characterName: r.characterName,
    action: r.action,
    formula: r.formula,
    dice: r.individualResults as unknown as DiceRollView['dice'],
    attribute: (r.attribute as DiceRollView['attribute']) ?? null,
    skillId: r.skillId,
    modifier: r.modifier,
    proficiency: r.proficiency,
    extraBonus: r.extraBonus,
    total: r.total,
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
