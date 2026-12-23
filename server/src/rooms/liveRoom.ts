import type {
  BallState,
  BoardStateView,
  CategoryView,
  ScoreboardView,
  SanctionView,
  CharacterView,
  DiceRollView,
  Drawing,
  FieldSettings,
  Marker,
  ParticipantView,
  Role,
  RoomInfo,
  RoomSettings,
  RoomState,
  RoomStatus,
  SnapshotView,
  TokenView,
} from '@shared/index';

export interface LiveParticipant {
  id: string;
  displayName: string;
  role: Role;
  lastSeenAt: Date;
}

interface Lock {
  participantId: string;
  expiresAt: number;
}

const LOCK_MS = 5000;
const PROCESSED_LIMIT = 1000;

/**
 * Estado oficial de una partida cargada en memoria. Es la fuente de verdad
 * mientras la sala está activa; cada cambio se guarda en PostgreSQL.
 */
export class LiveRoom {
  id: string;
  name: string;
  inviteCode: string;
  status: RoomStatus;
  settings: RoomSettings;
  createdAt: Date;
  participants = new Map<string, LiveParticipant>();
  /** participantId → ids de sockets conectados. */
  connections = new Map<string, Set<string>>();
  characters = new Map<string, CharacterView>();
  tokens = new Map<string, TokenView>();
  field: FieldSettings;
  ball: BallState;
  markers: Marker[];
  drawings: Drawing[];
  version: number;
  rolls: DiceRollView[] = [];
  snapshots: SnapshotView[] = [];
  categories: CategoryView[] = [];
  scoreboard: ScoreboardView = { homeName: 'Local', awayName: 'Visitante', goals: [] };
  /** Historial de tarjetas (incluye las retiradas). */
  sanctions: SanctionView[] = [];
  /** Trazos temporales activos: id → autor y temporizador de borrado. No se guardan. */
  traces = new Map<string, { participantId: string; points: number; timer: NodeJS.Timeout | null }>();
  locks = new Map<string, Lock>();
  private processed = new Map<string, unknown>();
  lastActivity = Date.now();

  constructor(init: {
    id: string;
    name: string;
    inviteCode: string;
    status: RoomStatus;
    settings: RoomSettings;
    createdAt: Date;
    field: FieldSettings;
    ball: BallState;
    markers: Marker[];
    drawings: Drawing[];
    version: number;
  }) {
    this.id = init.id;
    this.name = init.name;
    this.inviteCode = init.inviteCode;
    this.status = init.status;
    this.settings = init.settings;
    this.createdAt = init.createdAt;
    this.field = init.field;
    this.ball = init.ball;
    this.markers = init.markers;
    this.drawings = init.drawings;
    this.version = init.version;
  }

  /* ---------- Acciones idempotentes ---------- */

  wasProcessed(actionId: string): { hit: true; result: unknown } | { hit: false } {
    return this.processed.has(actionId) ? { hit: true, result: this.processed.get(actionId) } : { hit: false };
  }

  remember(actionId: string, result: unknown) {
    this.processed.set(actionId, result);
    if (this.processed.size > PROCESSED_LIMIT) {
      const first = this.processed.keys().next().value;
      if (first !== undefined) this.processed.delete(first);
    }
  }

  /* ---------- Bloqueos de arrastre (evitan que dos usuarios muevan lo mismo) ---------- */

  lockHolder(key: string): string | null {
    const l = this.locks.get(key);
    if (!l) return null;
    if (l.expiresAt < Date.now()) {
      this.locks.delete(key);
      return null;
    }
    return l.participantId;
  }

  /** Devuelve true si el participante obtiene (o renueva) el bloqueo. */
  acquire(key: string, participantId: string): boolean {
    const holder = this.lockHolder(key);
    if (holder && holder !== participantId) return false;
    this.locks.set(key, { participantId, expiresAt: Date.now() + LOCK_MS });
    return true;
  }

  release(key: string, participantId: string) {
    if (this.locks.get(key)?.participantId === participantId) this.locks.delete(key);
  }

  releaseAll(participantId: string): boolean {
    let changed = false;
    for (const [k, l] of this.locks) if (l.participantId === participantId) {
      this.locks.delete(k);
      changed = true;
    }
    return changed;
  }

  locksView(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const k of this.locks.keys()) {
      const h = this.lockHolder(k);
      if (h) out[k] = h;
    }
    return out;
  }

  /* ---------- Presencia ---------- */

  isConnected(pid: string): boolean {
    return (this.connections.get(pid)?.size ?? 0) > 0;
  }

  connectionCount(): number {
    let n = 0;
    for (const s of this.connections.values()) n += s.size;
    return n;
  }

  dm(): LiveParticipant | undefined {
    for (const p of this.participants.values()) if (p.role === 'DM') return p;
    return undefined;
  }

  /* ---------- Vistas ---------- */

  info(): RoomInfo {
    return {
      id: this.id,
      name: this.name,
      inviteCode: this.inviteCode,
      status: this.status,
      settings: this.settings,
      dmName: this.dm()?.displayName ?? 'DM',
      createdAt: this.createdAt.toISOString(),
    };
  }

  participantsView(): ParticipantView[] {
    return [...this.participants.values()]
      .map((p) => ({ id: p.id, displayName: p.displayName, role: p.role, connected: this.isConnected(p.id), lastSeenAt: p.lastSeenAt.toISOString() }))
      .sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === 'DM' ? -1 : 1));
  }

  boardView(): BoardStateView {
    return { fieldSettings: this.field, ball: this.ball, markers: this.markers, drawings: this.drawings, version: this.version };
  }

  stateFor(participantId: string): RoomState {
    const me = this.participants.get(participantId)!;
    return {
      room: this.info(),
      me: { participantId: me.id, displayName: me.displayName, role: me.role },
      participants: this.participantsView(),
      characters: [...this.characters.values()],
      tokens: [...this.tokens.values()],
      board: this.boardView(),
      rolls: this.rolls,
      locks: this.locksView(),
      snapshots: me.role === 'DM' ? this.snapshots : [],
      categories: this.categories,
      scoreboard: this.scoreboard,
      sanctions: this.sanctions,
    };
  }
}
