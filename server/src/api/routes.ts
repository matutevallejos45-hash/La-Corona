import express, { type Request, type Response, type NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { createRoomSchema, joinRoomSchema, recoverSchema } from '@shared/index';
import { authenticate, AUTH_MESSAGES } from '../auth/sessions';
import { hashToken, newId, randomToken, roomIdFromAdminKey, safeEqualHex } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { toCharacterView } from '../database/mappers';
import { config } from '../config';
import { avatarPath, createRoom, duplicateRoom, getLoadedRoom } from '../rooms/roomManager';
import type { IO } from '../sockets/context';
import { detectImage } from '../services/images';

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.output<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, r.error.issues[0]?.message ?? 'Datos no válidos.');
  return r.data;
}

/** Lee "Authorization: Bearer <token>" y "X-Room-Id". */
async function requireSession(req: Request) {
  const auth = req.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const roomId = req.get('x-room-id') ?? '';
  const res = await authenticate(roomId, token);
  if (!res.ok) throw new HttpError(401, AUTH_MESSAGES[res.reason]);
  return res.participant;
}

export function createApi(io: IO) {
  const api = express.Router();
  const strict = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiadas solicitudes. Espera un minuto.' } });
  const normal = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Demasiadas solicitudes.' } });

  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  /** El DM crea una partida. La credencial privada solo se entrega aquí. */
  api.post('/rooms', strict, express.json({ limit: '4kb' }), wrap(async (req, res) => {
    const body = parse(createRoomSchema, req.body);
    const r = await createRoom(body.roomName, body.displayName);
    res.status(201).json(r);
  }));

  /** Vista pública previa del enlace de invitación (sala de espera). */
  api.get('/invite/:code', normal, wrap(async (req, res) => {
    const code = String(req.params.code);
    const room = await prisma.gameRoom.findUnique({
      where: { inviteCode: code },
      select: { id: true, name: true, status: true, participants: { where: { status: 'ACTIVE' }, select: { id: true, displayName: true, role: true } } },
    });
    if (!room) throw new HttpError(404, 'El enlace de invitación no es válido.');
    const live = getLoadedRoom(room.id);
    res.json({
      roomId: room.id,
      name: room.name,
      status: room.status,
      dmName: room.participants.find((p) => p.role === 'DM')?.displayName ?? 'DM',
      participants: room.participants.map((p) => ({ displayName: p.displayName, role: p.role, connected: live?.isConnected(p.id) ?? false })),
    });
  }));

  /** Un jugador entra con su nombre. Recibe una sesión vinculada a la sala. */
  api.post('/invite/:code/join', strict, express.json({ limit: '4kb' }), wrap(async (req, res) => {
    const body = parse(joinRoomSchema, req.body);
    const room = await prisma.gameRoom.findUnique({ where: { inviteCode: String(req.params.code) }, select: { id: true, status: true } });
    if (!room) throw new HttpError(404, 'El enlace de invitación no es válido.');
    if (room.status === 'LOCKED') throw new HttpError(403, 'El DM bloqueó la entrada de nuevos participantes.');
    if (room.status === 'CLOSED') throw new HttpError(403, 'La partida está cerrada.');
    const count = await prisma.roomParticipant.count({ where: { roomId: room.id, status: 'ACTIVE' } });
    if (count >= 40) throw new HttpError(403, 'La partida está llena.');
    const sessionToken = randomToken();
    const p = await prisma.roomParticipant.create({
      data: { id: newId(), roomId: room.id, sessionIdHash: hashToken(sessionToken), displayName: body.displayName, role: 'PLAYER' },
    });
    const live = getLoadedRoom(room.id);
    if (live) {
      live.participants.set(p.id, { id: p.id, displayName: p.displayName, role: 'PLAYER', lastSeenAt: p.lastSeenAt });
      io.to(room.id).emit('participants', live.participantsView());
    }
    res.status(201).json({ roomId: room.id, participantId: p.id, sessionToken });
  }));

  /** Comprueba una sesión guardada en este navegador. */
  api.post('/session', normal, express.json({ limit: '4kb' }), wrap(async (req, res) => {
    const { roomId, sessionToken } = parse(z.object({ roomId: z.string().max(64), sessionToken: z.string().max(200) }), req.body);
    const r = await authenticate(roomId, sessionToken);
    if (!r.ok) throw new HttpError(401, AUTH_MESSAGES[r.reason]);
    res.json({ participantId: r.participant.id, role: r.participant.role, displayName: r.participant.displayName });
  }));

  /** Resumen de las partidas guardadas en este navegador (para "Mis partidas"). */
  api.post('/rooms/summary', normal, express.json({ limit: '32kb' }), wrap(async (req, res) => {
    const { sessions } = parse(z.object({ sessions: z.array(z.object({ roomId: z.string().max(64), sessionToken: z.string().max(200) })).max(50) }), req.body);
    const out = [];
    for (const s of sessions) {
      const r = await authenticate(s.roomId, s.sessionToken);
      if (!r.ok) {
        out.push({ roomId: s.roomId, valid: false, reason: AUTH_MESSAGES[r.reason] });
        continue;
      }
      const room = await prisma.gameRoom.findUnique({ where: { id: s.roomId }, select: { name: true, status: true, updatedAt: true, inviteCode: true } });
      out.push({ roomId: s.roomId, valid: true, role: r.participant.role, displayName: r.participant.displayName, ...room });
    }
    res.json({ rooms: out });
  }));

  /**
   * El DM recupera el control con su credencial privada (otro navegador o tras
   * perder la sesión). Se emite una sesión nueva y la anterior deja de valer.
   */
  api.post('/recover', strict, express.json({ limit: '4kb' }), wrap(async (req, res) => {
    const { adminKey } = parse(recoverSchema, req.body);
    const roomId = roomIdFromAdminKey(adminKey);
    const room = roomId ? await prisma.gameRoom.findUnique({ where: { id: roomId }, select: { id: true, inviteCode: true, ownerCredentialHash: true } }) : null;
    if (!room || !safeEqualHex(room.ownerCredentialHash, hashToken(adminKey))) throw new HttpError(401, 'La credencial de DM no es válida.');
    const dm = await prisma.roomParticipant.findFirst({ where: { roomId: room.id, role: 'DM' } });
    if (!dm) throw new HttpError(500, 'La partida no tiene DM.');
    const sessionToken = randomToken();
    await prisma.roomParticipant.update({ where: { id: dm.id }, data: { sessionIdHash: hashToken(sessionToken), status: 'ACTIVE' } });
    // Desconecta las sesiones antiguas del DM.
    const sockets = await io.in(room.id).fetchSockets();
    for (const s of sockets) if (s.data.participantId === dm.id) {
      s.emit('session:ended', { reason: 'replaced', message: 'Se recuperó el control de DM desde otro navegador.' });
      s.disconnect(true);
    }
    res.json({ roomId: room.id, inviteCode: room.inviteCode, sessionToken });
  }));

  /** Duplica una partida (solo el DM). La copia tiene credencial nueva. */
  api.post('/rooms/:roomId/duplicate', strict, wrap(async (req, res) => {
    const p = await requireSession(req);
    if (p.role !== 'DM' || p.roomId !== req.params.roomId) throw new HttpError(403, 'Solo el DM puede duplicar la partida.');
    if (getLoadedRoom(p.roomId)) await ioPersistFlush?.(p.roomId);
    const r = await duplicateRoom(p.roomId, p.displayName);
    res.status(201).json(r);
  }));

  /* ---------- Imágenes de los personajes ---------- */

  api.put(
    '/characters/:characterId/avatar',
    strict,
    express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: config.maxAvatarBytes }),
    wrap(async (req, res) => {
      const p = await requireSession(req);
      const ch = await prisma.character.findFirst({ where: { id: String(req.params.characterId), roomId: p.roomId } });
      if (!ch) throw new HttpError(404, 'El personaje no existe.');
      if (p.role !== 'DM' && ch.ownerParticipantId !== p.id) throw new HttpError(403, 'Solo puedes cambiar la imagen de tus personajes.');
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) throw new HttpError(400, 'Envía una imagen PNG, JPEG o WebP (máx. 512 KB).');
      const mime = detectImage(body);
      if (!mime) throw new HttpError(415, 'El archivo no es una imagen PNG, JPEG o WebP válida.');
      const url = avatarPath(ch.id);
      const bytes = new Uint8Array(body);
      const row = await prisma.$transaction(async (tx) => {
        await tx.characterAvatar.upsert({ where: { characterId: ch.id }, create: { characterId: ch.id, mimeType: mime, data: bytes }, update: { mimeType: mime, data: bytes } });
        return tx.character.update({ where: { id: ch.id }, data: { avatarUrl: url } });
      });
      const view = toCharacterView(row);
      getLoadedRoom(p.roomId)?.characters.set(view.id, view);
      io.to(p.roomId).emit('character:upsert', view);
      res.json({ avatarUrl: url });
    }),
  );

  api.delete('/characters/:characterId/avatar', strict, wrap(async (req, res) => {
    const p = await requireSession(req);
    const ch = await prisma.character.findFirst({ where: { id: String(req.params.characterId), roomId: p.roomId } });
    if (!ch) throw new HttpError(404, 'El personaje no existe.');
    if (p.role !== 'DM' && ch.ownerParticipantId !== p.id) throw new HttpError(403, 'Solo puedes cambiar la imagen de tus personajes.');
    await prisma.characterAvatar.deleteMany({ where: { characterId: ch.id } });
    const row = await prisma.character.update({ where: { id: ch.id }, data: { avatarUrl: null } });
    const view = toCharacterView(row);
    getLoadedRoom(p.roomId)?.characters.set(view.id, view);
    io.to(p.roomId).emit('character:upsert', view);
    res.json({ ok: true });
  }));

  api.get('/avatars/:characterId', normal, wrap(async (req, res) => {
    const a = await prisma.characterAvatar.findUnique({ where: { characterId: String(req.params.characterId) } });
    if (!a) throw new HttpError(404, 'Sin imagen.');
    res.set({
      'Content-Type': a.mimeType,
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    res.send(Buffer.from(a.data));
  }));

  api.use((_req, _res, next) => next(new HttpError(404, 'Ruta no encontrada.')));

  // Errores: mensaje seguro, sin trazas ni detalles internos.
  api.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'El archivo es demasiado grande.' });
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON no válido.' });
    console.error('[api]', err);
    res.status(500).json({ error: 'Error interno del servidor.' });
  });

  return api;
}

/** Se asigna desde index.ts para vaciar el guardado pendiente antes de duplicar. */
export let ioPersistFlush: ((roomId: string) => Promise<boolean>) | undefined;
export function setPersistFlush(fn: (roomId: string) => Promise<boolean>) {
  ioPersistFlush = fn;
}
