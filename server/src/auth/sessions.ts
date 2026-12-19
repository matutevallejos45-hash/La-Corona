import { prisma } from '../database/prisma';
import { config } from '../config';
import { hashToken } from './tokens';

export type AuthFailure = 'invalid' | 'expired' | 'kicked' | 'closed';

/** Valida un token de sesión para una sala. Nunca confía en el nombre visible. */
export async function authenticate(roomId: string, sessionToken: string) {
  if (typeof roomId !== 'string' || typeof sessionToken !== 'string' || sessionToken.length < 20 || sessionToken.length > 200) {
    return { ok: false as const, reason: 'invalid' as AuthFailure };
  }
  const p = await prisma.roomParticipant.findUnique({ where: { sessionIdHash: hashToken(sessionToken) }, include: { room: { select: { status: true } } } });
  if (!p || p.roomId !== roomId) return { ok: false as const, reason: 'invalid' as AuthFailure };
  if (p.status === 'KICKED') return { ok: false as const, reason: 'kicked' as AuthFailure };
  if (p.role === 'PLAYER') {
    const maxAge = config.playerSessionDays * 24 * 3600 * 1000;
    if (Date.now() - p.lastSeenAt.getTime() > maxAge) return { ok: false as const, reason: 'expired' as AuthFailure };
    if (p.room.status === 'CLOSED') return { ok: false as const, reason: 'closed' as AuthFailure };
  }
  return { ok: true as const, participant: p };
}

export const AUTH_MESSAGES: Record<AuthFailure, string> = {
  invalid: 'La sesión no es válida para esta partida.',
  expired: 'Tu sesión caducó. Vuelve a entrar con el enlace de invitación.',
  kicked: 'El DM te retiró de esta partida.',
  closed: 'La partida está cerrada.',
};
