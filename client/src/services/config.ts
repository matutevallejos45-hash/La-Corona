import { normalizeServerUrl } from './serverUrl';

/**
 * URL del backend, ya limpia (solo el origin, p. ej. "https://la-corona-server.onrender.com").
 * Vacía en desarrollo: Vite reenvía /api y /socket.io al backend local.
 * En producción es obligatoria.
 */
const result = normalizeServerUrl(import.meta.env.VITE_SERVER_URL, { allowEmpty: import.meta.env.DEV });

export const SERVER_URL: string = result.url;

/** Mensaje de error si VITE_SERVER_URL falta o tiene un formato inválido; null si está bien. */
export const SERVER_URL_ERROR: string | null = result.ok ? null : result.error;

if (SERVER_URL_ERROR) console.error(`[La Corona] ${SERVER_URL_ERROR}`);

export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return /^https?:/.test(path) ? path : `${SERVER_URL}${path}`;
}
