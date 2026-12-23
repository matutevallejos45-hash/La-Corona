import { randomUUID } from 'node:crypto';
import { cardStatus, type CardAnnounce, type SanctionView } from '@shared/index';
import { newId } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { toSanctionView } from '../database/mappers';
import { requireDM } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';

const MAX_SANCTIONS = 1000;

function emitSanctions(c: Ctx) {
  c.io.to(c.room.id).emit('sanctions', c.room.sanctions);
}

/**
 * Tarjetas amarillas y rojas. Solo el DM las aplica o retira; todos las ven.
 * Reglas: 2.ª amarilla ⇒ se guarda la amarilla + una roja por acumulación (distinta de la roja directa).
 * Nada se borra: retirar marca la sanción (y las que dependen de ella) como retirada.
 * Todo el cálculo y la escritura van dentro de la cola por sala, así dos clics seguidos no se pisan.
 */
export function registerCardHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean) {
  on(ctx, socket, 'card:give', 'cardGive', limit, async (c, d) => {
    requireDM(c.me);
    const result = await c.persistence.run(c.room.id, async () => {
      const ch = c.room.characters.get(d.characterId);
      if (!ch) throw new UserError('El personaje no existe en esta partida.');
      if (c.room.sanctions.length >= MAX_SANCTIONS) throw new UserError('Se alcanzó el máximo de sanciones registradas en la partida.');
      const st = cardStatus(c.room.sanctions, ch.id);
      if (st.red) throw new UserError(`${ch.name} ${ch.surname} ya está expulsado.`.replace(/\s+/g, ' '));
      const owner = ch.ownerParticipantId ? c.room.participants.get(ch.ownerParticipantId) : undefined;
      const base = {
        roomId: c.room.id,
        characterId: ch.id,
        characterName: `${ch.name} ${ch.surname}`.trim().slice(0, 170),
        ownerParticipantId: ch.ownerParticipantId,
        ownerName: (owner?.displayName ?? 'Sin jugador').slice(0, 80),
        reason: d.reason,
        dmParticipantId: c.me.id,
      };
      const rows: Parameters<typeof prisma.sanction.create>[0]['data'][] = [];
      let cause: CardAnnounce['cause'];
      if (d.kind === 'RED') {
        rows.push({ ...base, id: newId(), type: 'RED_DIRECT' });
        cause = 'DIRECT';
      } else if (st.yellows >= 1) {
        const yellowId = newId();
        const now = Date.now();
        rows.push({ ...base, id: yellowId, type: 'YELLOW', createdAt: new Date(now) });
        rows.push({ ...base, id: newId(), type: 'RED_SECOND_YELLOW', causeId: yellowId, createdAt: new Date(now + 1) });
        cause = 'SECOND_YELLOW';
      } else {
        rows.push({ ...base, id: newId(), type: 'YELLOW' });
        cause = 'YELLOW';
      }
      const created = await prisma.$transaction(rows.map((data) => prisma.sanction.create({ data })));
      const views = created.map(toSanctionView);
      c.room.sanctions = [...c.room.sanctions, ...views];
      return { views, cause, base };
    });
    emitSanctions(c);
    const last = result.views[result.views.length - 1];
    const announce: CardAnnounce = {
      id: last.id,
      kind: result.cause === 'YELLOW' ? 'YELLOW' : 'RED',
      cause: result.cause,
      characterName: result.base.characterName,
      ownerName: result.base.ownerName,
      reason: d.reason,
    };
    c.io.to(c.room.id).emit('card:announce', announce);
    audit(c, 'card.give', { characterId: d.characterId, cause: result.cause, sanctionIds: result.views.map((v) => v.id), reason: d.reason });
    return { cause: result.cause, sanctions: result.views };
  });

  on(ctx, socket, 'card:revoke', 'cardRevoke', limit, async (c, d) => {
    requireDM(c.me);
    const revoked = await c.persistence.run(c.room.id, async () => {
      const target = c.room.sanctions.find((s) => s.id === d.sanctionId);
      if (!target) throw new UserError('La sanción no existe.');
      if (target.revokedAt) throw new UserError('Esa sanción ya fue retirada.');
      const active = c.room.sanctions.filter((s) => !s.revokedAt && s.characterId === target.characterId && s.characterName === target.characterName);
      const ids = new Set([target.id]);
      if (target.type === 'YELLOW') {
        // Sin dos amarillas no hay roja por acumulación.
        for (const s of active) if (s.type === 'RED_SECOND_YELLOW') ids.add(s.id);
      } else if (target.type === 'RED_SECOND_YELLOW') {
        // Retirar la roja por acumulación también retira la amarilla que la provocó.
        const cause = active.find((s) => s.id === target.causeId) ?? [...active].reverse().find((s) => s.type === 'YELLOW');
        if (cause) ids.add(cause.id);
      }
      const at = new Date();
      const note = d.note || 'Retirada por el DM';
      await prisma.sanction.updateMany({ where: { id: { in: [...ids] }, roomId: c.room.id, revokedAt: null }, data: { revokedAt: at, revokedById: c.me.id, revokeNote: note } });
      c.room.sanctions = c.room.sanctions.map((s): SanctionView => (ids.has(s.id) ? { ...s, revokedAt: at.toISOString(), revokedById: c.me.id, revokeNote: note } : s));
      return [...ids];
    });
    emitSanctions(c);
    audit(c, 'card.revoke', { sanctionIds: revoked, note: d.note });
    return { revoked };
  });

  /**
   * Limpia el historial visible de un personaje: oculta sus tarjetas ya retiradas.
   * Las vigentes no se tocan. Las filas quedan en la base (hiddenAt) para auditoría.
   */
  on(ctx, socket, 'card:clearHistory', 'cardClearHistory', limit, async (c, d) => {
    requireDM(c.me);
    const n = await c.persistence.run(c.room.id, async () => {
      const ids = c.room.sanctions.filter((s) => s.characterId === d.characterId && s.revokedAt).map((s) => s.id);
      if (!ids.length) return 0;
      await prisma.sanction.updateMany({ where: { id: { in: ids }, roomId: c.room.id }, data: { hiddenAt: new Date() } });
      const set = new Set(ids);
      c.room.sanctions = c.room.sanctions.filter((s) => !set.has(s.id));
      return ids.length;
    });
    if (n) emitSanctions(c);
    audit(c, 'card.clearHistory', { characterId: d.characterId, count: n });
    return { count: n };
  });

  /** Nuevo partido: retira todas las tarjetas vigentes de la sala (quedan en el historial). */
  on(ctx, socket, 'card:clearAll', 'cardClearAll', limit, async (c) => {
    requireDM(c.me);
    const n = await c.persistence.run(c.room.id, async () => {
      const ids = c.room.sanctions.filter((s) => !s.revokedAt).map((s) => s.id);
      if (!ids.length) return 0;
      const at = new Date();
      const note = 'Nuevo partido: tarjetas reiniciadas';
      await prisma.sanction.updateMany({ where: { id: { in: ids }, roomId: c.room.id, revokedAt: null }, data: { revokedAt: at, revokedById: c.me.id, revokeNote: note } });
      const set = new Set(ids);
      c.room.sanctions = c.room.sanctions.map((s) => (set.has(s.id) ? { ...s, revokedAt: at.toISOString(), revokedById: c.me.id, revokeNote: note } : s));
      return ids.length;
    });
    if (n) emitSanctions(c);
    audit(c, 'card.clearAll', { count: n });
    return { count: n };
  });

  /** Efectos de sonido: solo se envía el identificador del efecto, con un id único. No toca el marcador. */
  on(ctx, socket, 'sound:play', 'soundPlay', limit, (c, d) => {
    requireDM(c.me);
    const id = randomUUID();
    c.io.to(c.room.id).emit('sound', { id, effect: d.effect });
    return { id };
  });
}
