import type { Prisma } from '@prisma/client';
import { DEFAULT_FIELD, DEFAULT_ROOM_SETTINGS, type SnapshotView } from '@shared/index';
import { prisma } from '../database/prisma';
import { readBall, readDrawings, readField, readMarkers, readSettings, toCategoryView, toCharacterView, toGoalView, toRollView, toSanctionView, toTokenView } from '../database/mappers';
import { hashToken, newAdminKey, newId, randomToken } from '../auth/tokens';
import { config } from '../config';
import { LiveRoom } from './liveRoom';

const rooms = new Map<string, LiveRoom>();
const loading = new Map<string, Promise<LiveRoom | null>>();

export function getLoadedRoom(id: string): LiveRoom | undefined {
  return rooms.get(id);
}

export function loadedRooms(): IterableIterator<LiveRoom> {
  return rooms.values();
}

/** Carga una sala desde PostgreSQL (o la devuelve si ya está en memoria). */
export function loadRoom(id: string): Promise<LiveRoom | null> {
  const existing = rooms.get(id);
  if (existing) return Promise.resolve(existing);
  let p = loading.get(id);
  if (!p) {
    p = fetchRoom(id).finally(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

async function fetchRoom(id: string): Promise<LiveRoom | null> {
  const r = await prisma.gameRoom.findUnique({
    where: { id },
    include: {
      participants: { where: { status: 'ACTIVE' } },
      characters: true,
      tokens: true,
      board: true,
      snapshots: { select: { id: true, label: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
      categories: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
      scoreboard: true,
      goals: { orderBy: { createdAt: 'asc' } },
      sanctions: { where: { hiddenAt: null }, orderBy: { createdAt: 'asc' }, take: 1000 },
    },
  });
  if (!r) return null;
  let board = r.board;
  if (!board) {
    board = await prisma.boardState.create({
      data: { id: newId(), roomId: r.id, fieldSettings: DEFAULT_FIELD as unknown as Prisma.InputJsonValue, ballPosition: { x: 0.5, y: 0.5, visible: true } },
    });
  }
  const rolls = await prisma.diceRoll.findMany({ where: { roomId: id, hiddenAt: null }, orderBy: { createdAt: 'desc' }, take: config.historyLimit });
  const room = new LiveRoom({
    id: r.id,
    name: r.name,
    inviteCode: r.inviteCode,
    status: r.status,
    settings: readSettings(r.settings),
    createdAt: r.createdAt,
    field: readField(board.fieldSettings),
    ball: readBall(board.ballPosition),
    markers: readMarkers(board.markers),
    drawings: readDrawings(board.drawings),
    version: board.version,
  });
  for (const p of r.participants) room.participants.set(p.id, { id: p.id, displayName: p.displayName, role: p.role, lastSeenAt: p.lastSeenAt });
  for (const c of r.characters) room.characters.set(c.id, toCharacterView(c));
  for (const t of r.tokens) room.tokens.set(t.id, toTokenView(t));
  room.rolls = rolls.reverse().map(toRollView);
  room.snapshots = r.snapshots.map(toSnapshotView);
  room.categories = r.categories.map(toCategoryView);
  room.scoreboard = {
    homeName: r.scoreboard?.homeName ?? 'Local',
    awayName: r.scoreboard?.awayName ?? 'Visitante',
    goals: r.goals.map(toGoalView),
  };
  room.sanctions = r.sanctions.map(toSanctionView);
  // Si dos cargas compitieron, conservar la primera.
  const already = rooms.get(id);
  if (already) return already;
  rooms.set(id, room);
  return room;
}

export function toSnapshotView(s: { id: string; label: string; createdAt: Date }): SnapshotView {
  return { id: s.id, label: s.label, createdAt: s.createdAt.toISOString() };
}

export function unloadRoom(id: string) {
  rooms.delete(id);
}

/** Genera un código de invitación aleatorio y único. */
async function uniqueInviteCode(): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = randomToken(15); // 120 bits → 20 caracteres
    if (!(await prisma.gameRoom.findUnique({ where: { inviteCode: code }, select: { id: true } }))) return code;
  }
  throw new Error('No se pudo generar un código de invitación');
}

export interface CreatedRoom {
  roomId: string;
  inviteCode: string;
  adminKey: string;
  sessionToken: string;
  participantId: string;
}

/** Crea una sala nueva con su DM. La credencial y la sesión solo se devuelven una vez. */
export async function createRoom(roomName: string, dmName: string): Promise<CreatedRoom> {
  const roomId = newId();
  const adminKey = newAdminKey(roomId);
  const sessionToken = randomToken();
  const participantId = newId();
  const inviteCode = await uniqueInviteCode();
  await prisma.$transaction([
    prisma.gameRoom.create({
      data: {
        id: roomId,
        name: roomName,
        inviteCode,
        ownerCredentialHash: hashToken(adminKey),
        settings: DEFAULT_ROOM_SETTINGS as unknown as Prisma.InputJsonValue,
      },
    }),
    prisma.roomParticipant.create({ data: { id: participantId, roomId, sessionIdHash: hashToken(sessionToken), displayName: dmName, role: 'DM' } }),
    prisma.boardState.create({
      data: { id: newId(), roomId, fieldSettings: DEFAULT_FIELD as unknown as Prisma.InputJsonValue, ballPosition: { x: 0.5, y: 0.5, visible: true } },
    }),
  ]);
  return { roomId, inviteCode, adminKey, sessionToken, participantId };
}

/** Duplica una partida: configuración, personajes, fichas y tablero. No copia participantes ni historial. */
export async function duplicateRoom(sourceId: string, dmName: string): Promise<CreatedRoom> {
  const src = await prisma.gameRoom.findUnique({
    where: { id: sourceId },
    include: { characters: { include: { avatar: true } }, tokens: true, board: true, categories: true, scoreboard: true },
  });
  if (!src) throw new Error('Sala no encontrada');
  const created = await createRoom(`${src.name} (copia)`.slice(0, 60), dmName);
  const idMap = new Map<string, string>();
  await prisma.$transaction(async (tx) => {
    await tx.gameRoom.update({ where: { id: created.roomId }, data: { settings: src.settings as Prisma.InputJsonValue } });
    // Categorías y nombres de los equipos (los goles no se copian: la copia empieza 0 a 0).
    const catMap = new Map<string, string>();
    for (const cat of src.categories) {
      const cid = newId();
      catMap.set(cat.id, cid);
      await tx.category.create({ data: { id: cid, roomId: created.roomId, name: cat.name, sortOrder: cat.sortOrder } });
    }
    if (src.scoreboard) {
      await tx.scoreboard.create({ data: { roomId: created.roomId, homeName: src.scoreboard.homeName, awayName: src.scoreboard.awayName } });
    }
    for (const c of src.characters) {
      const nid = newId();
      idMap.set(c.id, nid);
      await tx.character.create({
        data: {
          id: nid,
          roomId: created.roomId,
          ownerParticipantId: null,
          sourceJson: c.sourceJson as Prisma.InputJsonValue,
          sourceVersion: c.sourceVersion,
          name: c.name,
          surname: c.surname,
          age: c.age,
          level: c.level,
          ego: c.ego,
          stats: c.stats as Prisma.InputJsonValue,
          skills: c.skills,
          story: c.story,
          likes: c.likes,
          dislikes: c.dislikes,
          connections: c.connections,
          goals: c.goals,
          weapon: c.weapon,
          avatarUrl: c.avatar ? avatarPath(nid) : null,
          categoryId: c.categoryId ? (catMap.get(c.categoryId) ?? null) : null,
        },
      });
      if (c.avatar) await tx.characterAvatar.create({ data: { characterId: nid, mimeType: c.avatar.mimeType, data: c.avatar.data } });
    }
    for (const t of src.tokens) {
      const cid = idMap.get(t.characterId);
      if (cid) await tx.boardToken.create({ data: { id: newId(), roomId: created.roomId, characterId: cid, x: t.x, y: t.y, size: t.size, visible: t.visible } });
    }
    if (src.board) {
      await tx.boardState.update({
        where: { roomId: created.roomId },
        data: {
          fieldSettings: src.board.fieldSettings as Prisma.InputJsonValue,
          ballPosition: src.board.ballPosition as Prisma.InputJsonValue,
          markers: src.board.markers as Prisma.InputJsonValue,
          drawings: src.board.drawings as Prisma.InputJsonValue,
        },
      });
    }
  });
  return created;
}

export function avatarPath(characterId: string): string {
  return `/api/avatars/${characterId}?v=${Date.now().toString(36)}`;
}
