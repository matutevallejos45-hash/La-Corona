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
  createdAt: string;
}

export interface ScoreboardView {
  homeName: string;
  awayName: string;
  goals: GoalView[];
}

/** Trazo temporal (clic derecho). No se guarda: desaparece a los 4 s. */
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
}

export type SaveStatus = 'saving' | 'saved' | 'error';
