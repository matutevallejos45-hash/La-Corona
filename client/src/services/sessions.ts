/**
 * Sesiones guardadas en este navegador. localStorage solo guarda la
 * identidad local (token de sesión y, para el DM, su credencial privada);
 * el estado de la partida vive en el servidor.
 */
export interface StoredSession {
  roomId: string;
  sessionToken: string;
  /** Solo en el navegador donde se creó la partida (o donde se recuperó). */
  adminKey?: string;
  inviteCode?: string;
  name?: string;
  role?: 'DM' | 'PLAYER';
  savedAt: string;
}

const KEY = 'lacorona.sessions.v1';

function readAll(): Record<string, StoredSession> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeAll(all: Record<string, StoredSession>) {
  localStorage.setItem(KEY, JSON.stringify(all));
}

export const sessions = {
  all: () => Object.values(readAll()).sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
  get: (roomId: string): StoredSession | undefined => readAll()[roomId],
  byInvite: (code: string): StoredSession | undefined => Object.values(readAll()).find((s) => s.inviteCode === code),
  save(s: Omit<StoredSession, 'savedAt'> & { savedAt?: string }) {
    const all = readAll();
    all[s.roomId] = { ...all[s.roomId], ...s, savedAt: new Date().toISOString() };
    writeAll(all);
  },
  remove(roomId: string, keepAdminKey = true) {
    const all = readAll();
    const s = all[roomId];
    if (s?.adminKey && keepAdminKey) all[roomId] = { ...s, sessionToken: '' };
    else delete all[roomId];
    writeAll(all);
  },
};

/** Preferencias visuales locales (no afectan a la partida). */
const PREFS = 'lacorona.prefs.v1';
export interface Prefs {
  sidebarOpen: boolean;
  showNames: boolean;
}
export const prefs = {
  get(): Prefs {
    try {
      return { sidebarOpen: true, showNames: true, ...JSON.parse(localStorage.getItem(PREFS) ?? '{}') };
    } catch {
      return { sidebarOpen: true, showNames: true };
    }
  },
  set(p: Partial<Prefs>) {
    localStorage.setItem(PREFS, JSON.stringify({ ...prefs.get(), ...p }));
  },
};

export function newActionId(): string {
  return crypto.randomUUID();
}
