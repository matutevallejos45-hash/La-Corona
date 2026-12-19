import type { CharacterView, PermissionKey } from '@shared/index';
import type { LiveParticipant, LiveRoom } from '../rooms/liveRoom';

/**
 * Reglas de permisos. El DM puede todo; los jugadores dependen de los
 * permisos de la sala y de ser dueños del personaje.
 */
export class Forbidden extends Error {}

export const isDM = (p: LiveParticipant) => p.role === 'DM';

export function allowed(room: LiveRoom, p: LiveParticipant, key: PermissionKey): boolean {
  return isDM(p) || room.settings.permissions[key] === true;
}

export function owns(p: LiveParticipant, c: CharacterView | undefined): boolean {
  return !!c && c.ownerParticipantId === p.id;
}

export function requireDM(p: LiveParticipant) {
  if (!isDM(p)) throw new Forbidden('Solo el DM puede hacer esto.');
}

export function requirePermission(room: LiveRoom, p: LiveParticipant, key: PermissionKey, message: string) {
  if (!allowed(room, p, key)) throw new Forbidden(message);
}

export function canMoveCharacterToken(room: LiveRoom, p: LiveParticipant, c: CharacterView | undefined): boolean {
  return isDM(p) || (room.settings.permissions.moveTokens && owns(p, c));
}

export function canPlaceCharacter(room: LiveRoom, p: LiveParticipant, c: CharacterView | undefined): boolean {
  return isDM(p) || (room.settings.permissions.placeTokens && owns(p, c));
}

export function canRollFor(p: LiveParticipant, c: CharacterView | undefined): boolean {
  return isDM(p) || owns(p, c);
}
