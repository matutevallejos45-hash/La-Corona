import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { prisma } from '../database/prisma';
import { AUTH_MESSAGES, authenticate } from '../auth/sessions';
import { config } from '../config';
import { getLoadedRoom, loadedRooms, loadRoom, unloadRoom } from '../rooms/roomManager';
import { registerRoomHandlers } from '../rooms/handlers';
import { registerBoardHandlers } from '../board/handlers';
import { registerCharacterHandlers } from '../characters/handlers';
import { registerDiceHandlers } from '../dice/handlers';
import { registerCardHandlers } from '../cards/handlers';
import { registerScoreHandlers } from '../score/handlers';
import { registerCategoryHandlers } from '../characters/categories';
import { endTracesOf, registerTraceHandlers } from '../board/traces';
import { Persistence } from '../services/persistence';
import { makeLimiter, type Ctx, type IO } from './context';

export function createSocketServer(http: HttpServer) {
  const io: IO = new Server(http, {
    cors: { origin: config.clientOrigins, credentials: false },
    maxHttpBufferSize: 300 * 1024, // JSON de fichas: máx. 200 KB
    pingInterval: 20000,
    pingTimeout: 20000,
    connectionStateRecovery: { maxDisconnectionDuration: 60_000, skipMiddlewares: false },
  });

  const persistence = new Persistence(
    (id) => getLoadedRoom(id),
    (roomId, status, message) => io.to(roomId).emit('save:status', { status, at: new Date().toISOString(), message }),
  );

  // Autenticación en el handshake: sala + token de sesión.
  io.use(async (socket, next) => {
    try {
      const { roomId, sessionToken } = (socket.handshake.auth ?? {}) as { roomId?: string; sessionToken?: string };
      const res = await authenticate(String(roomId ?? ''), String(sessionToken ?? ''));
      if (!res.ok) return next(Object.assign(new Error(AUTH_MESSAGES[res.reason]), { data: { reason: res.reason } }));
      const room = await loadRoom(res.participant.roomId);
      if (!room) return next(new Error('La partida no existe.'));
      const p = res.participant;
      if (!room.participants.has(p.id)) room.participants.set(p.id, { id: p.id, displayName: p.displayName, role: p.role, lastSeenAt: p.lastSeenAt });
      socket.data.roomId = room.id;
      socket.data.participantId = p.id;
      next();
    } catch (err) {
      console.error('[socket] handshake', err);
      next(new Error('No se pudo conectar con la partida.'));
    }
  });

  io.on('connection', async (socket) => {
    const { roomId, participantId } = socket.data;
    const room = getLoadedRoom(roomId);
    if (!room) return socket.disconnect(true);

    const ctx = (): Ctx | null => {
      const r = getLoadedRoom(roomId);
      const me = r?.participants.get(participantId);
      if (!r || !me) return null;
      if (me.role !== 'DM' && r.status === 'CLOSED') return null;
      return { io, socket, room: r, me, persistence };
    };

    await socket.join(roomId);
    let set = room.connections.get(participantId);
    if (!set) room.connections.set(participantId, (set = new Set()));
    set.add(socket.id);
    const me = room.participants.get(participantId)!;
    me.lastSeenAt = new Date();
    room.lastActivity = Date.now();
    void prisma.roomParticipant
      .update({ where: { id: participantId }, data: { connectedAt: new Date(), lastSeenAt: me.lastSeenAt } })
      .catch(() => undefined);

    socket.emit('state:full', room.stateFor(participantId));
    io.to(roomId).emit('participants', room.participantsView());

    const limit = makeLimiter(20, 60);
    // Movimiento conjunto (ficha + pelota) y trazos comparten este cupo: ~2 flujos a 60 Hz.
    const moveLimit = makeLimiter(120, 180);

    socket.on('room:sync', (ack) => {
      const c = ctx();
      if (typeof ack !== 'function') return;
      if (!c) return ack({ ok: false, error: 'No estás en la partida.' });
      ack({ ok: true, data: c.room.stateFor(c.me.id) });
    });

    registerRoomHandlers(socket, ctx, limit);
    registerBoardHandlers(socket, ctx, limit, moveLimit);
    registerCharacterHandlers(socket, ctx, limit);
    registerDiceHandlers(socket, ctx, limit);
    registerScoreHandlers(socket, ctx, limit);
    registerCardHandlers(socket, ctx, limit);
    registerCategoryHandlers(socket, ctx, limit);
    registerTraceHandlers(socket, ctx, moveLimit);

    socket.on('disconnect', () => {
      const r = getLoadedRoom(roomId);
      if (!r) return;
      const s = r.connections.get(participantId);
      s?.delete(socket.id);
      if (s && s.size === 0) {
        r.connections.delete(participantId);
        const c = ctx();
        if (c) endTracesOf(c, participantId);
        if (r.releaseAll(participantId)) io.to(roomId).emit('token:locks', r.locksView());
        const p = r.participants.get(participantId);
        if (p) {
          p.lastSeenAt = new Date();
          void prisma.roomParticipant.update({ where: { id: participantId }, data: { lastSeenAt: p.lastSeenAt } }).catch(() => undefined);
        }
      }
      io.to(roomId).emit('participants', r.participantsView());
    });
  });

  // Descarga de memoria las salas sin conexiones (los datos siguen en PostgreSQL).
  const sweeper = setInterval(async () => {
    for (const r of [...loadedRooms()]) {
      if (r.connectionCount() === 0 && Date.now() - r.lastActivity > config.roomIdleMs) {
        if (await persistence.flush(r.id)) unloadRoom(r.id);
      }
    }
  }, 60_000);
  sweeper.unref();

  return { io, persistence };
}
