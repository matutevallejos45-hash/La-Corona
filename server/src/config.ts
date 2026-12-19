function list(v: string | undefined, fallback: string[]): string[] {
  const items = (v ?? '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);
  return items.length ? items : fallback;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  clientOrigins: list(process.env.CLIENT_ORIGIN, ['http://localhost:5173']),
  playerSessionDays: Number(process.env.PLAYER_SESSION_DAYS ?? 30),
  isProd: process.env.NODE_ENV === 'production',
  /** Tiempo sin conexiones tras el cual una sala se descarga de memoria (sigue en la base de datos). */
  roomIdleMs: 10 * 60 * 1000,
  /** Retraso del guardado automático tras un cambio del tablero. */
  autosaveDelayMs: 400,
  maxAvatarBytes: 512 * 1024,
  maxCharactersPerPlayer: 6,
  maxCharactersPerRoom: 60,
  maxMarkers: 200,
  maxDrawings: 300,
  maxSnapshots: 30,
  historyLimit: 150,
};
