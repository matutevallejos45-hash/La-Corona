import { schemas, TRACE_TTL_MS } from '@shared/index';
import { allowed } from '../permissions';
import type { AppSocket, Ctx } from '../sockets/context';
import type { LiveRoom } from '../rooms/liveRoom';

const MAX_ACTIVE_PER_PARTICIPANT = 6;
const MAX_POINTS_PER_TRACE = 1500;
/** Si el cliente nunca envía "fin" (p. ej. se cortó), el trazo vence igual. */
const IDLE_MS = 8000;

/** Programa el borrado del trazo y avisa a toda la sala cuando vence. */
function schedule(c: Ctx, room: LiveRoom, key: string, ms: number) {
  const t = room.traces.get(key);
  if (!t) return;
  if (t.timer) clearTimeout(t.timer);
  t.timer = setTimeout(() => {
    room.traces.delete(key);
    c.io.to(room.id).emit('trace:remove', { id: key });
  }, ms);
  t.timer.unref?.();
}

/**
 * Trazos temporales (clic derecho). No se guardan en la base de datos:
 * el servidor valida y reenvía los puntos a la sala, y 4 s después del fin
 * ordena a todos los clientes que lo borren.
 */
export function registerTraceHandlers(socket: AppSocket, ctx: () => Ctx | null, moveLimit: () => boolean) {
  socket.on('trace:draw', (payload) => {
    if (!moveLimit()) return;
    const c = ctx();
    if (!c || !allowed(c.room, c.me, 'traces')) return;
    const parsed = schemas.traceDraw.safeParse(payload);
    if (!parsed.success) return;
    const d = parsed.data;
    const key = `${c.me.id}:${d.traceId}`;
    let t = c.room.traces.get(key);
    if (!t) {
      const mine = [...c.room.traces.values()].filter((x) => x.participantId === c.me.id).length;
      if (mine >= MAX_ACTIVE_PER_PARTICIPANT) return;
      t = { participantId: c.me.id, points: 0, timer: null };
      c.room.traces.set(key, t);
    }
    if (t.points + d.points.length > MAX_POINTS_PER_TRACE) return;
    t.points += d.points.length;
    schedule(c, c.room, key, IDLE_MS);
    socket.to(c.room.id).emit('trace:points', { id: key, participantId: c.me.id, color: d.color, points: d.points });
  });

  socket.on('trace:end', (payload) => {
    const c = ctx();
    if (!c) return;
    const parsed = schemas.traceEnd.safeParse(payload);
    if (!parsed.success) return;
    schedule(c, c.room, `${c.me.id}:${parsed.data.traceId}`, TRACE_TTL_MS);
  });
}

/** Al desconectarse, los trazos de esa persona vencen a los 4 s. */
export function endTracesOf(c: Ctx, participantId: string) {
  for (const [key, t] of c.room.traces) if (t.participantId === participantId) schedule(c, c.room, key, TRACE_TTL_MS);
}
