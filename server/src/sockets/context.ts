import type { Server, Socket } from 'socket.io';
import { ZodError } from 'zod';
import { schemas, type Ack, type ClientToServerEvents, type ServerToClientEvents, type Schemas } from '@shared/index';
import type { z } from 'zod';
import { Forbidden } from '../permissions';
import { RollError } from '../dice/roller';
import type { LiveParticipant, LiveRoom } from '../rooms/liveRoom';
import type { Persistence } from '../services/persistence';
import { prisma } from '../database/prisma';
import { newId } from '../auth/tokens';
import type { Prisma } from '@prisma/client';

export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
export interface SocketData {
  roomId: string;
  participantId: string;
}

export interface Ctx {
  io: IO;
  socket: AppSocket;
  room: LiveRoom;
  me: LiveParticipant;
  persistence: Persistence;
}

/** Error que se muestra al usuario tal cual. */
export class UserError extends Error {}

export function userMessage(err: unknown): string {
  if (err instanceof ZodError) return 'Datos no válidos: ' + err.issues.map((i) => i.message).slice(0, 2).join('; ');
  if (err instanceof Forbidden || err instanceof UserError || err instanceof RollError) return err.message;
  console.error('[socket] error inesperado', err);
  return 'Error interno del servidor.';
}

/** Limitador simple por socket (cubo de fichas). */
export function makeLimiter(ratePerSec: number, burst: number) {
  let tokens = burst;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + ((now - last) / 1000) * ratePerSec);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

type Handler<K extends keyof Schemas, R> = (ctx: Ctx, data: z.output<Schemas[K]>) => Promise<R> | R;

/**
 * Registra un evento con ack: limita frecuencia, comprueba que el participante
 * sigue en la sala, valida el payload con zod, evita procesar dos veces el
 * mismo actionId y traduce errores a mensajes seguros.
 */
export function on<K extends keyof Schemas, R>(
  ctx: () => Ctx | null,
  socket: AppSocket,
  event: keyof ClientToServerEvents,
  schemaKey: K,
  limiter: () => boolean,
  fn: Handler<K, R>,
) {
  socket.on(event as never, (async (payload: unknown, ack: Ack<R>) => {
    const reply: Ack<R> = typeof ack === 'function' ? ack : () => undefined;
    if (!limiter()) return reply({ ok: false, error: 'Demasiadas acciones seguidas. Espera un momento.' });
    const c = ctx();
    if (!c) return reply({ ok: false, error: 'No estás en la partida.' });
    try {
      const data = schemas[schemaKey].parse(payload) as z.output<Schemas[K]>;
      const aid = (data as { actionId?: string }).actionId;
      if (aid) {
        const seen = c.room.wasProcessed(`${c.me.id}:${aid}`);
        if (seen.hit) return reply(seen.result as never);
      }
      c.room.lastActivity = Date.now();
      const result = await fn(c, data);
      const res = { ok: true as const, data: result };
      if (aid) c.room.remember(`${c.me.id}:${aid}`, res);
      reply(res);
    } catch (err) {
      reply({ ok: false, error: userMessage(err) });
    }
  }) as never);
}

/** Registra un evento importante en el historial de auditoría (sin bloquear la respuesta). */
export function audit(ctx: Ctx, eventType: string, payload: Record<string, unknown>) {
  void ctx.persistence
    .run(ctx.room.id, () =>
      prisma.roomEvent.create({ data: { id: newId(), roomId: ctx.room.id, participantId: ctx.me.id, eventType, payload: payload as Prisma.InputJsonValue } }),
    )
    .catch((e) => console.error('[auditoría]', e));
}
