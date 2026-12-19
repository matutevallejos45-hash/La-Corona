import type { Prisma } from '@prisma/client';
import { PERMISSION_KEYS, type BallState, type Drawing, type FieldSettings, type Marker } from '@shared/index';
import { hashToken, newId, randomToken } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { readBall, readDrawings, readField, readMarkers, toTokenView } from '../database/mappers';
import { config } from '../config';
import { requireDM } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';
import { toSnapshotView } from './roomManager';

interface SnapshotData {
  field: FieldSettings;
  ball: BallState;
  markers: Marker[];
  drawings: Drawing[];
  tokens: { characterId: string; x: number; y: number; size: number; visible: boolean }[];
}

async function saveSettings(c: Ctx) {
  await c.persistence.run(c.room.id, () =>
    prisma.gameRoom.update({ where: { id: c.room.id }, data: { settings: c.room.settings as unknown as Prisma.InputJsonValue } }),
  );
  c.io.to(c.room.id).emit('room:settings', c.room.settings);
  c.io.to(c.room.id).emit('room:info', c.room.info());
}

export function registerRoomHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean) {
  on(ctx, socket, 'room:permissions', 'permissionsUpdate', limit, async (c, d) => {
    requireDM(c.me);
    const next = { ...c.room.settings.permissions };
    for (const k of PERMISSION_KEYS) if (typeof d.permissions[k] === 'boolean') next[k] = d.permissions[k]!;
    c.room.settings = { ...c.room.settings, permissions: next };
    await saveSettings(c);
    audit(c, 'room.permissions', next);
    return null;
  });

  on(ctx, socket, 'room:settings', 'settingsUpdate', limit, async (c, d) => {
    requireDM(c.me);
    if (d.lockCharacterUpdates !== undefined) c.room.settings = { ...c.room.settings, lockCharacterUpdates: d.lockCharacterUpdates };
    await saveSettings(c);
    return null;
  });

  on(ctx, socket, 'room:field', 'fieldUpdate', limit, (c, d) => {
    requireDM(c.me);
    const defined = Object.fromEntries(Object.entries(d.field).filter(([, v]) => v !== undefined));
    // Las posiciones son normalizadas (0–1): cambiar las medidas no las altera.
    c.room.field = { ...c.room.field, ...defined };
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('field', c.room.field);
    return null;
  });

  on(ctx, socket, 'room:status', 'roomStatus', limit, async (c, d) => {
    requireDM(c.me);
    await c.persistence.run(c.room.id, () => prisma.gameRoom.update({ where: { id: c.room.id }, data: { status: d.status } }));
    c.room.status = d.status;
    c.io.to(c.room.id).emit('room:info', c.room.info());
    if (d.status === 'CLOSED') {
      // Los jugadores salen; los datos se conservan y el DM puede reabrirla.
      const sockets = await c.io.in(c.room.id).fetchSockets();
      for (const s of sockets) {
        const p = c.room.participants.get(s.data.participantId);
        if (p && p.role !== 'DM') {
          s.emit('session:ended', { reason: 'closed', message: 'El DM cerró la partida.' });
          s.disconnect(true);
        }
      }
    }
    audit(c, 'room.status', { status: d.status });
    return null;
  });

  on(ctx, socket, 'room:rename', 'roomRename', limit, async (c, d) => {
    requireDM(c.me);
    await c.persistence.run(c.room.id, () => prisma.gameRoom.update({ where: { id: c.room.id }, data: { name: d.name } }));
    c.room.name = d.name;
    c.io.to(c.room.id).emit('room:info', c.room.info());
    return null;
  });

  on(ctx, socket, 'participant:kick', 'participantKick', limit, async (c, d) => {
    requireDM(c.me);
    const p = c.room.participants.get(d.participantId);
    if (!p) throw new UserError('El participante no existe.');
    if (p.role === 'DM') throw new UserError('No puedes expulsar al DM.');
    // Se invalida su sesión: el hash nuevo no corresponde a ningún token conocido.
    await c.persistence.run(c.room.id, () =>
      prisma.roomParticipant.update({ where: { id: p.id }, data: { status: 'KICKED', sessionIdHash: hashToken(randomToken()) } }),
    );
    c.room.participants.delete(p.id);
    c.room.releaseAll(p.id);
    const sockets = await c.io.in(c.room.id).fetchSockets();
    for (const s of sockets) if (s.data.participantId === p.id) {
      s.emit('session:ended', { reason: 'kicked', message: 'El DM te retiró de esta partida.' });
      s.disconnect(true);
    }
    c.room.connections.delete(p.id);
    c.io.to(c.room.id).emit('participants', c.room.participantsView());
    audit(c, 'participant.kick', { participantId: p.id, name: p.displayName });
    return null;
  });

  /* ---------- Guardado manual y puntos de guardado ---------- */

  on(ctx, socket, 'room:save', 'manualSave', limit, async (c) => {
    requireDM(c.me);
    c.persistence.markBoard(c.room);
    for (const t of c.room.tokens.keys()) c.persistence.markToken(c.room, t);
    const ok = await c.persistence.flush(c.room.id);
    if (!ok) throw new UserError('No se pudo guardar la partida.');
    return null;
  });

  on(ctx, socket, 'snapshot:save', 'snapshotSave', limit, async (c, d) => {
    requireDM(c.me);
    if (c.room.snapshots.length >= config.maxSnapshots) throw new UserError(`Máximo ${config.maxSnapshots} puntos de guardado. Borra alguno.`);
    const data: SnapshotData = {
      field: c.room.field,
      ball: c.room.ball,
      markers: c.room.markers,
      drawings: c.room.drawings,
      tokens: [...c.room.tokens.values()].map((t) => ({ characterId: t.characterId, x: t.x, y: t.y, size: t.size, visible: t.visible })),
    };
    const label = d.label.trim() || `Guardado ${new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}`;
    const row = await c.persistence.run(c.room.id, () =>
      prisma.boardSnapshot.create({ data: { id: newId(), roomId: c.room.id, label: label.slice(0, 60), data: data as unknown as Prisma.InputJsonValue } }),
    );
    c.room.snapshots = [toSnapshotView(row), ...c.room.snapshots];
    emitSnapshots(c);
    return null;
  });

  on(ctx, socket, 'snapshot:load', 'snapshotLoad', limit, async (c, d) => {
    requireDM(c.me);
    const snap = await prisma.boardSnapshot.findFirst({ where: { id: d.snapshotId, roomId: c.room.id } });
    if (!snap) throw new UserError('El punto de guardado no existe.');
    const data = snap.data as unknown as SnapshotData;
    await c.persistence.flush(c.room.id);
    const tokens = (data.tokens ?? []).filter((t) => c.room.characters.has(t.characterId)).map((t) => ({ ...t, id: newId(), roomId: c.room.id }));
    c.room.field = readField(data.field);
    c.room.ball = readBall(data.ball);
    c.room.markers = readMarkers(data.markers);
    c.room.drawings = readDrawings(data.drawings);
    c.room.version += 1;
    await c.persistence.run(c.room.id, () =>
      prisma.$transaction([
        prisma.boardToken.deleteMany({ where: { roomId: c.room.id } }),
        prisma.boardToken.createMany({ data: tokens }),
        prisma.boardState.update({
          where: { roomId: c.room.id },
          data: {
            fieldSettings: c.room.field as unknown as Prisma.InputJsonValue,
            ballPosition: c.room.ball as unknown as Prisma.InputJsonValue,
            markers: c.room.markers as unknown as Prisma.InputJsonValue,
            drawings: c.room.drawings as unknown as Prisma.InputJsonValue,
            version: c.room.version,
          },
        }),
      ]),
    );
    c.room.tokens.clear();
    c.room.locks.clear();
    for (const t of tokens) c.room.tokens.set(t.id, toTokenView({ ...t, metadata: {} }));
    c.io.to(c.room.id).emit('board:full', { board: c.room.boardView(), tokens: [...c.room.tokens.values()] });
    audit(c, 'snapshot.load', { snapshotId: snap.id, label: snap.label });
    return null;
  });

  on(ctx, socket, 'snapshot:delete', 'snapshotDelete', limit, async (c, d) => {
    requireDM(c.me);
    await c.persistence.run(c.room.id, () => prisma.boardSnapshot.deleteMany({ where: { id: d.snapshotId, roomId: c.room.id } }));
    c.room.snapshots = c.room.snapshots.filter((s) => s.id !== d.snapshotId);
    emitSnapshots(c);
    return null;
  });
}

/** Los puntos de guardado solo se envían al DM. */
function emitSnapshots(c: Ctx) {
  const dm = c.room.dm();
  if (!dm) return;
  for (const sid of c.room.connections.get(dm.id) ?? []) c.io.to(sid).emit('snapshots', c.room.snapshots);
}
