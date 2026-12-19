/** URL del backend. Vacía en desarrollo: Vite reenvía /api y /socket.io. */
export const SERVER_URL = (import.meta.env.VITE_SERVER_URL ?? '').replace(/\/$/, '');

export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^https?:/.test(path) ? path : `${SERVER_URL}${path}`;
}
