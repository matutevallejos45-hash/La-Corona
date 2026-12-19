import { newId } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { config } from '../config';
import { canMoveCharacterToken, canPlaceCharacter, Forbidden, isDM, requireDM, requirePermission } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';

const BALL = 'ball';

export function registerBoardHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean, moveLimit: () => boolean) {
  /* ---------- Fichas ---------- */

  on(ctx, socket, 'token:place', 'tokenPlace', limit, async (c, d) => {
    const ch = c.room.characters.get(d.characterId);
    if (!ch) throw new UserError('El personaje no existe.');
    if (!canPlaceCharacter(c.room, c.me, ch)) throw new Forbidden('No tienes permiso para colocar este personaje.');
    for (const t of c.room.tokens.values()) if (t.characterId === ch.id) throw new UserError('Este personaje ya está en el campo.');
    const token = { id: newId(), characterId: ch.id, x: d.x, y: d.y, size: 1, visible: true };
    await c.persistence.run(c.room.id, () => prisma.boardToken.create({ data: { ...token, roomId: c.room.id } }));
    c.room.tokens.set(token.id, token);
    c.io.to(c.room.id).emit('token:upsert', token);
    return token;
  });

  on(ctx, socket, 'token:remove', 'tokenRemove', limit, async (c, d) => {
    const t = c.room.tokens.get(d.tokenId);
    if (!t) return null;
    if (!canPlaceCharacter(c.room, c.me, c.room.characters.get(t.characterId))) throw new Forbidden('No tienes permiso para retirar esta ficha.');
    // Retirar la ficha no borra al personaje.
    await c.persistence.run(c.room.id, () => prisma.boardToken.deleteMany({ where: { id: t.id, roomId: c.room.id } }));
    c.room.tokens.delete(t.id);
    c.room.locks.delete(t.id);
    c.io.to(c.room.id).emit('token:removed', { tokenId: t.id });
    return null;
  });

  on(ctx, socket, 'token:grab', 'tokenGrab', limit, (c, d) => {
    const t = c.room.tokens.get(d.tokenId);
    if (!t) throw new UserError('La ficha no existe.');
    if (!canMoveCharacterToken(c.room, c.me, c.room.characters.get(t.characterId))) throw new Forbidden('No puedes mover esta ficha.');
    if (!c.room.acquire(t.id, c.me.id)) throw new UserError('Otro participante está moviendo esta ficha.');
    c.io.to(c.room.id).emit('token:locks', c.room.locksView());
    return null;
  });

  // Movimiento continuo: sin ack ni guardado, solo se retransmite (volátil).
  socket.on('token:move', (p) => {
    if (!moveLimit()) return;
    const c = ctx();
    if (!c) return;
    const parsed = (c && typeof p === 'object' && p) as { tokenId?: unknown; x?: unknown; y?: unknown };
    if (typeof parsed.tokenId !== 'string' || !isCoord(parsed.x) || !isCoord(parsed.y)) return;
    const t = c.room.tokens.get(parsed.tokenId);
    if (!t || c.room.lockHolder(t.id) !== c.me.id) return;
    if (!canMoveCharacterToken(c.room, c.me, c.room.characters.get(t.characterId))) return;
    c.room.acquire(t.id, c.me.id); // renueva el bloqueo
    t.x = parsed.x;
    t.y = parsed.y;
    socket.to(c.room.id).volatile.emit('token:moving', { tokenId: t.id, x: t.x, y: t.y, by: c.me.id });
  });

  on(ctx, socket, 'token:drop', 'tokenDrop', limit, (c, d) => {
    const t = c.room.tokens.get(d.tokenId);
    if (!t) throw new UserError('La ficha no existe.');
    if (!canMoveCharacterToken(c.room, c.me, c.room.characters.get(t.characterId))) throw new Forbidden('No puedes mover esta ficha.');
    const holder = c.room.lockHolder(t.id);
    if (holder && holder !== c.me.id) throw new UserError('Otro participante está moviendo esta ficha.');
    t.x = d.x;
    t.y = d.y;
    c.room.release(t.id, c.me.id);
    c.persistence.markToken(c.room, t.id);
    c.io.to(c.room.id).emit('token:upsert', t);
    c.io.to(c.room.id).emit('token:locks', c.room.locksView());
    return t;
  });

  on(ctx, socket, 'token:resize', 'tokenResize', limit, (c, d) => {
    const t = c.room.tokens.get(d.tokenId);
    if (!t) throw new UserError('La ficha no existe.');
    if (!canMoveCharacterToken(c.room, c.me, c.room.characters.get(t.characterId))) throw new Forbidden('No puedes cambiar esta ficha.');
    t.size = Math.round(d.size * 100) / 100;
    c.persistence.markToken(c.room, t.id);
    c.io.to(c.room.id).emit('token:upsert', t);
    return t;
  });

  /* ---------- Pelota ---------- */

  socket.on('ball:move', (p) => {
    if (!moveLimit()) return;
    const c = ctx();
    if (!c) return;
    const parsed = (typeof p === 'object' && p) as { x?: unknown; y?: unknown };
    if (!isCoord(parsed.x) || !isCoord(parsed.y)) return;
    if (!(isDM(c.me) || c.room.settings.permissions.moveBall)) return;
    if (!c.room.acquire(BALL, c.me.id)) return;
    c.room.ball.x = parsed.x;
    c.room.ball.y = parsed.y;
    socket.to(c.room.id).volatile.emit('ball:moving', { x: parsed.x, y: parsed.y, by: c.me.id });
  });

  on(ctx, socket, 'ball:drop', 'ballDrop', limit, (c, d) => {
    requirePermission(c.room, c.me, 'moveBall', 'El DM no habilitó mover la pelota.');
    const holder = c.room.lockHolder(BALL);
    if (holder && holder !== c.me.id) throw new UserError('Otro participante está moviendo la pelota.');
    c.room.ball = { x: d.x, y: d.y, visible: d.visible ?? c.room.ball.visible };
    c.room.release(BALL, c.me.id);
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('ball:update', c.room.ball);
    return c.room.ball;
  });

  on(ctx, socket, 'ball:visibility', 'ballVisibility', limit, (c, d) => {
    requireDM(c.me);
    c.room.ball = { ...c.room.ball, visible: d.visible };
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('ball:update', c.room.ball);
    return null;
  });

  /* ---------- Marcadores ---------- */

  on(ctx, socket, 'marker:add', 'markerAdd', limit, (c, d) => {
    requirePermission(c.room, c.me, 'editMarkers', 'El DM no habilitó los marcadores.');
    if (c.room.markers.length >= config.maxMarkers) throw new UserError('Se alcanzó el máximo de marcadores.');
    const m = { id: newId(), kind: d.kind, x: d.x, y: d.y, label: d.label.trim(), color: d.color, radius: d.radius };
    c.room.markers = [...c.room.markers, m];
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('markers', c.room.markers);
    return m;
  });

  on(ctx, socket, 'marker:update', 'markerUpdate', limit, (c, d) => {
    requirePermission(c.room, c.me, 'editMarkers', 'El DM no habilitó los marcadores.');
    const { actionId: _a, markerId, ...patch } = d;
    const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    let found = false;
    c.room.markers = c.room.markers.map((m) => (m.id === markerId ? ((found = true), { ...m, ...defined }) : m));
    if (!found) throw new UserError('El marcador no existe.');
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('markers', c.room.markers);
    return null;
  });

  on(ctx, socket, 'marker:remove', 'markerRemove', limit, (c, d) => {
    requirePermission(c.room, c.me, 'editMarkers', 'El DM no habilitó los marcadores.');
    c.room.markers = c.room.markers.filter((m) => m.id !== d.markerId);
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('markers', c.room.markers);
    return null;
  });

  /* ---------- Dibujos ---------- */

  on(ctx, socket, 'drawing:add', 'drawingAdd', limit, (c, d) => {
    requirePermission(c.room, c.me, 'drawing', 'El DM no habilitó las herramientas de dibujo.');
    if (c.room.drawings.length >= config.maxDrawings) throw new UserError('Se alcanzó el máximo de dibujos. Borra alguno.');
    const points = d.kind === 'line' || d.kind === 'arrow' ? [d.points[0], d.points[d.points.length - 1]] : d.points;
    const dr = { id: newId(), kind: d.kind, points: points.map(([x, y]) => [round4(x), round4(y)] as [number, number]), color: d.color, width: d.width, authorId: c.me.id };
    c.room.drawings = [...c.room.drawings, dr];
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('drawings', c.room.drawings);
    return dr;
  });

  on(ctx, socket, 'drawing:remove', 'drawingRemove', limit, (c, d) => {
    const dr = c.room.drawings.find((x) => x.id === d.drawingId);
    if (!dr) return null;
    if (!isDM(c.me) && !(c.room.settings.permissions.drawing && dr.authorId === c.me.id)) throw new Forbidden('Solo puedes borrar tus propios dibujos.');
    c.room.drawings = c.room.drawings.filter((x) => x.id !== d.drawingId);
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('drawings', c.room.drawings);
    return null;
  });

  on(ctx, socket, 'drawing:clear', 'drawingClear', limit, (c) => {
    requireDM(c.me);
    c.room.drawings = [];
    c.persistence.markBoard(c.room);
    c.io.to(c.room.id).emit('drawings', c.room.drawings);
    audit(c, 'drawings.clear', {});
    return null;
  });
}

function isCoord(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;
