import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Token aleatorio de alta entropía en base64url. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Identificador interno aleatorio (no secuencial). */
export function newId(): string {
  return randomBytes(12).toString('base64url');
}

/** Hash SHA-256 (los tokens son aleatorios de 256 bits, no contraseñas elegidas por personas). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Credencial del DM: "<roomId>.<secreto>". El id permite localizar la sala; el secreto la protege. */
export function newAdminKey(roomId: string): string {
  return `${roomId}.${randomToken(32)}`;
}

export function roomIdFromAdminKey(key: string): string | null {
  const i = key.indexOf('.');
  if (i <= 0) return null;
  const id = key.slice(0, i);
  return /^[A-Za-z0-9_-]{8,40}$/.test(id) ? id : null;
}
