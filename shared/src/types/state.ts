import type { Attribute } from '../constants/game';
import type { FieldSettings } from '../constants/field';
import type { RoomSettings } from '../constants/permissions';
import type { StatDetail } from '../import/blueLock';
import type { StatValues } from '../rules';

export type Role = 'DM' | 'PLAYER';
export type RoomStatus = 'OPEN' | 'LOCKED' | 'CLOSED';

export interface ParticipantView {
  id: string;
  displayName: string;
  role: Role;
  connected: boolean;
  lastSeenAt: string;
}

export interface CharacterView {
  id: string;
  ownerParticipantId: string | null;
  sourceVersion: number;
  name: string;
  surname: string;
  age: number | null;
  level: number;
  ego: number;
  stats: StatValues;
  statDetails: Record<Attribute, StatDetail>;
  skills: string[];
  story: string;
  likes: string;
  dislikes: string;
  connections: string;
  goals: string;
  weapon: string;
  avatarUrl: string | null;
  /** Categoría de organización (null = «Sin categoría»). Solo organiza: no cambia permisos ni dueño. */
  categoryId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TokenView {
  id: string;
  characterId: string;
  x: number;
  y: number;
  /** Multiplicador del tamaño por defecto (0.5–3). */
  size: number;
  visible: boolean;
}

export interface BallState {
  x: number;
  y: number;
  visible: boolean;
}

export const MARKER_KINDS = ['posicion', 'zona', 'objetivo', 'referencia', 'importante'] as const;
export type MarkerKind = (typeof MARKER_KINDS)[number];
export const MARKER_LABELS: Record<MarkerKind, string> = {
  posicion: 'Posición',
  zona: 'Zona',
  objetivo: 'Objetivo',
  referencia: 'Punto de referencia',
  importante: 'Ubicación importante',
};

export interface Marker {
  id: string;
  kind: MarkerKind;
  x: number;
  y: number;
  label: string;
  color: string;
  /** Radio en metros (solo zonas). */
  radius: number;
}

export const DRAWING_KINDS = ['line', 'arrow', 'path', 'area'] as const;
export type DrawingKind = (typeof DRAWING_KINDS)[number];

export interface Drawing {
  id: string;
  kind: DrawingKind;
  points: [number, number][];
  color: string;
  width: number;
  authorId: string;
}

export interface BoardStateView {
  fieldSettings: FieldSettings;
  ball: BallState;
  markers: Marker[];
  drawings: Drawing[];
  version: number;
}

export interface DiceRollView {
  id: string;
  participantId: string | null;
  participantName: string;
  characterId: string | null;
  characterName: string | null;
  action: string;
  formula: string;
  /** Resultados agrupados por dado. */
  dice: { sides: number; sign: 1 | -1; results: number[] }[];
  attribute: Attribute | null;
  skillId: string | null;
  modifier: number;
  proficiency: number;
  extraBonus: number;
  total: number;
  /** Calculado en el servidor con el dado natural (solo si la tirada tiene exactamente un d20). */
  critical: 'nat1' | 'nat20' | null;
  createdAt: string;
}

export interface CategoryView {
  id: string;
  name: string;
  sortOrder: number;
}

export type TeamSide = 'HOME' | 'AWAY';

export interface GoalView {
  id: string;
  team: TeamSide;
  scorerCharacterId: string | null;
  scorerName: string;
  /** Asistencia opcional ('' = sin asistencia). */
  assistCharacterId: string | null;
  assistName: string;
  createdAt: string;
}

export interface ScoreboardView {
  homeName: string;
  awayName: string;
  goals: GoalView[];
}

/** Trazo temporal (clic derecho). No se guarda: desaparece a los 4 s. */
export type SanctionType = 'YELLOW' | 'RED_DIRECT' | 'RED_SECOND_YELLOW';

/** Tarjeta aplicada por el DM. Las retiradas siguen en el historial con revokedAt. */
export interface SanctionView {
  id: string;
  characterId: string | null;
  characterName: string;
  ownerParticipantId: string | null;
  ownerName: string;
  type: SanctionType;
  reason: string;
  dmParticipantId: string | null;
  causeId: string | null;
  createdAt: string;
  revokedAt: string | null;
  revokedById: string | null;
  revokeNote: string;
}

/** Estado vigente de tarjetas de un personaje (derivado de las sanciones no retiradas). */
export interface CardStatus {
  yellows: number;
  red: 'DIRECT' | 'SECOND_YELLOW' | null;
}

export function cardStatus(sanctions: SanctionView[], characterId: string): CardStatus {
  let yellows = 0;
  let red: CardStatus['red'] = null;
  for (const s of sanctions) {
    if (s.characterId !== characterId || s.revokedAt) continue;
    if (s.type === 'YELLOW') yellows++;
    else if (s.type === 'RED_DIRECT') red = 'DIRECT';
    else if (s.type === 'RED_SECOND_YELLOW' && red !== 'DIRECT') red = 'SECOND_YELLOW';
  }
  return { yellows, red };
}

/** Anuncio a pantalla completa (solo en vivo; id único para no repetirlo). */
export interface CardAnnounce {
  id: string;
  kind: 'YELLOW' | 'RED';
  cause: 'YELLOW' | 'DIRECT' | 'SECOND_YELLOW';
  characterName: string;
  ownerName: string;
  reason: string;
}

export type SoundEffect = 'whistle' | 'goal';

export interface TraceView {
  id: string;
  participantId: string;
  color: string;
  points: [number, number][];
}

export const TRACE_TTL_MS = 4000;

export interface SnapshotView {
  id: string;
  label: string;
  createdAt: string;
}

export interface RoomInfo {
  id: string;
  name: string;
  inviteCode: string;
  status: RoomStatus;
  settings: RoomSettings;
  dmName: string;
  createdAt: string;
}

export interface MeView {
  participantId: string;
  displayName: string;
  role: Role;
}

export interface RoomState {
  room: RoomInfo;
  me: MeView;
  participants: ParticipantView[];
  characters: CharacterView[];
  tokens: TokenView[];
  board: BoardStateView;
  rolls: DiceRollView[];
  /** tokenId → participantId que la está arrastrando. */
  locks: Record<string, string>;
  snapshots: SnapshotView[];
  categories: CategoryView[];
  scoreboard: ScoreboardView;
  sanctions: SanctionView[];
}

export type SaveStatus = 'saving' | 'saved' | 'error';
