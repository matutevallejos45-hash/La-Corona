import type { Payload } from '../schemas';
import type { FieldSettings } from '../constants/field';
import type { RoomSettings } from '../constants/permissions';
import type {
  BallState,
  BoardStateView,
  CharacterView,
  DiceRollView,
  Drawing,
  Marker,
  ParticipantView,
  RoomInfo,
  RoomState,
  SaveStatus,
  SnapshotView,
  TokenView,
  CategoryView,
  ScoreboardView,
  SanctionView,
  CardAnnounce,
  SoundEffect,
} from './state';

export type Ack<T = unknown> = (res: { ok: true; data?: T } | { ok: false; error: string }) => void;

/** Eventos cliente → servidor. Todos se validan en el servidor. */
export interface ClientToServerEvents {
  'room:sync': (ack: Ack<RoomState>) => void;
  'token:place': (p: Payload<'tokenPlace'>, ack: Ack) => void;
  'token:remove': (p: Payload<'tokenRemove'>, ack: Ack) => void;
  'token:grab': (p: Payload<'tokenGrab'>, ack: Ack) => void;
  'token:move': (p: Payload<'tokenMove'>) => void;
  'token:drop': (p: Payload<'tokenDrop'>, ack: Ack) => void;
  'token:resize': (p: Payload<'tokenResize'>, ack: Ack) => void;
  'ball:move': (p: Payload<'ballMove'>) => void;
  'ball:drop': (p: Payload<'ballDrop'>, ack: Ack) => void;
  'ball:visibility': (p: Payload<'ballVisibility'>, ack: Ack) => void;
  'marker:add': (p: Payload<'markerAdd'>, ack: Ack) => void;
  'marker:update': (p: Payload<'markerUpdate'>, ack: Ack) => void;
  'marker:remove': (p: Payload<'markerRemove'>, ack: Ack) => void;
  'drawing:add': (p: Payload<'drawingAdd'>, ack: Ack) => void;
  'drawing:remove': (p: Payload<'drawingRemove'>, ack: Ack) => void;
  'drawing:clear': (p: Payload<'drawingClear'>, ack: Ack) => void;
  'dice:manual': (p: Payload<'manualRoll'>, ack: Ack<DiceRollView>) => void;
  'dice:character': (p: Payload<'characterRoll'>, ack: Ack<DiceRollView>) => void;
  'history:clear': (p: Payload<'historyClear'>, ack: Ack) => void;
  'character:import': (p: Payload<'characterImport'>, ack: Ack<CharacterView>) => void;
  'character:delete': (p: Payload<'characterDelete'>, ack: Ack) => void;
  'character:reassign': (p: Payload<'characterReassign'>, ack: Ack) => void;
  'room:permissions': (p: Payload<'permissionsUpdate'>, ack: Ack) => void;
  'room:settings': (p: Payload<'settingsUpdate'>, ack: Ack) => void;
  'room:field': (p: Payload<'fieldUpdate'>, ack: Ack) => void;
  'room:status': (p: Payload<'roomStatus'>, ack: Ack) => void;
  'room:rename': (p: Payload<'roomRename'>, ack: Ack) => void;
  'participant:kick': (p: Payload<'participantKick'>, ack: Ack) => void;
  'snapshot:save': (p: Payload<'snapshotSave'>, ack: Ack) => void;
  'snapshot:load': (p: Payload<'snapshotLoad'>, ack: Ack) => void;
  'snapshot:delete': (p: Payload<'snapshotDelete'>, ack: Ack) => void;
  'room:save': (p: Payload<'manualSave'>, ack: Ack) => void;
  'score:teams': (p: Payload<'scoreTeams'>, ack: Ack) => void;
  'goal:add': (p: Payload<'goalAdd'>, ack: Ack) => void;
  'goal:update': (p: Payload<'goalUpdate'>, ack: Ack) => void;
  'goal:remove': (p: Payload<'goalRemove'>, ack: Ack) => void;
  'card:give': (p: Payload<'cardGive'>, ack: Ack) => void;
  'card:revoke': (p: Payload<'cardRevoke'>, ack: Ack) => void;
  'card:clearAll': (p: Payload<'cardClearAll'>, ack: Ack) => void;
  'card:clearHistory': (p: Payload<'cardClearHistory'>, ack: Ack) => void;
  'sound:play': (p: Payload<'soundPlay'>, ack: Ack) => void;
  'category:create': (p: Payload<'categoryCreate'>, ack: Ack) => void;
  'category:rename': (p: Payload<'categoryRename'>, ack: Ack) => void;
  'category:delete': (p: Payload<'categoryDelete'>, ack: Ack) => void;
  'category:reorder': (p: Payload<'categoryReorder'>, ack: Ack) => void;
  'character:category': (p: Payload<'characterCategory'>, ack: Ack) => void;
  /** Trazo temporal: sin ack, se reenvía a la sala. */
  'trace:draw': (p: Payload<'traceDraw'>) => void;
  'trace:end': (p: Payload<'traceEnd'>) => void;
}

/** Eventos servidor → clientes de la sala. */
export interface ServerToClientEvents {
  'state:full': (s: RoomState) => void;
  'room:info': (r: RoomInfo) => void;
  'room:settings': (s: RoomSettings) => void;
  'participants': (p: ParticipantView[]) => void;
  'character:upsert': (c: CharacterView) => void;
  'character:removed': (p: { characterId: string }) => void;
  'token:upsert': (t: TokenView) => void;
  'token:removed': (p: { tokenId: string }) => void;
  'token:moving': (p: { tokenId: string; x: number; y: number; by: string }) => void;
  'token:locks': (locks: Record<string, string>) => void;
  'ball:moving': (p: { x: number; y: number; by: string }) => void;
  'ball:update': (b: BallState) => void;
  'markers': (m: Marker[]) => void;
  'drawings': (d: Drawing[]) => void;
  'field': (f: FieldSettings) => void;
  'board:full': (p: { board: BoardStateView; tokens: TokenView[] }) => void;
  'roll:new': (r: DiceRollView) => void;
  'history:cleared': () => void;
  'snapshots': (s: SnapshotView[]) => void;
  'save:status': (s: { status: SaveStatus; at: string; message?: string }) => void;
  'session:ended': (p: { reason: 'kicked' | 'closed' | 'replaced' | 'invalid'; message: string }) => void;
  'scoreboard': (s: ScoreboardView) => void;
  /** Historial completo de sanciones de la sala (el estado de cada ficha se deriva de acá). */
  'sanctions': (s: SanctionView[]) => void;
  /** Anuncio en vivo de una tarjeta (id único; no se reenvía al reconectar). */
  'card:announce': (a: CardAnnounce) => void;
  /** Efecto de sonido en vivo (id único; solo el identificador del efecto, nunca el audio). */
  'sound': (p: { id: string; effect: SoundEffect }) => void;
  'categories': (c: CategoryView[]) => void;
  /** Puntos nuevos de un trazo temporal (se agregan a los anteriores). */
  'trace:points': (p: { id: string; participantId: string; color: string; points: [number, number][] }) => void;
  /** El servidor indica que el trazo venció (4 s después de terminar). */
  'trace:remove': (p: { id: string }) => void;
}
