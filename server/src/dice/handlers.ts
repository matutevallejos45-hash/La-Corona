import type { Prisma } from '@prisma/client';
import type { DiceRollView } from '@shared/index';
import { newId } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { toRollView } from '../database/mappers';
import { config } from '../config';
import { canRollFor, Forbidden, requireDM } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';
import { characterRoll, manualRoll, type RollOutcome } from './roller';

/** Guarda la tirada y la distribuye a toda la sala. Idempotente por actionId. */
async function store(c: Ctx, actionId: string, out: RollOutcome, characterId: string | null, characterName: string | null): Promise<DiceRollView> {
  const existing = await prisma.diceRoll.findUnique({ where: { roomId_actionId: { roomId: c.room.id, actionId: `${c.me.id}:${actionId}` } } });
  if (existing) return toRollView(existing);
  const row = await c.persistence.run(c.room.id, () =>
    prisma.diceRoll.create({
      data: {
        id: newId(),
        roomId: c.room.id,
        actionId: `${c.me.id}:${actionId}`,
        participantId: c.me.id,
        participantName: c.me.displayName,
        characterId,
        characterName,
        action: out.action.slice(0, 80),
        formula: out.formula.slice(0, 80),
        attribute: out.attribute,
        skillId: out.skillId,
        individualResults: out.dice as unknown as Prisma.InputJsonValue,
        modifier: out.modifier,
        proficiency: out.proficiency,
        extraBonus: out.extraBonus,
        total: out.total,
      },
    }),
  );
  const view = toRollView(row);
  c.room.rolls = [...c.room.rolls, view].slice(-config.historyLimit);
  c.io.to(c.room.id).emit('roll:new', view);
  return view;
}

export function registerDiceHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean) {
  on(ctx, socket, 'dice:manual', 'manualRoll', limit, (c, d) => store(c, d.actionId, manualRoll(d.formula, d.extraBonus, d.action), null, null));

  on(ctx, socket, 'dice:character', 'characterRoll', limit, (c, d) => {
    const ch = c.room.characters.get(d.characterId);
    if (!ch) throw new UserError('El personaje no existe.');
    if (!canRollFor(c.me, ch)) throw new Forbidden('Solo puedes tirar con tus propios personajes.');
    const out = characterRoll(ch, d.attribute, d.skillId, d.dieSides, d.dieCount, d.extraBonus, d.action);
    return store(c, d.actionId, out, ch.id, `${ch.name} ${ch.surname}`.trim());
  });

  /** Limpia la vista del historial. Las tiradas no se borran de la base de datos. */
  on(ctx, socket, 'history:clear', 'historyClear', limit, async (c) => {
    requireDM(c.me);
    await c.persistence.run(c.room.id, () => prisma.diceRoll.updateMany({ where: { roomId: c.room.id, hiddenAt: null }, data: { hiddenAt: new Date() } }));
    c.room.rolls = [];
    c.io.to(c.room.id).emit('history:cleared');
    audit(c, 'history.clear', {});
    return null;
  });
}
