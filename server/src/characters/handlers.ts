import type { Prisma } from '@prisma/client';
import { parseCreatorJson } from '@shared/index';
import { newId } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { toCharacterView } from '../database/mappers';
import { config } from '../config';
import { Forbidden, isDM, owns, requireDM, requirePermission } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';

export function registerCharacterHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean) {
  /**
   * Importa (o reimporta) una ficha. El servidor vuelve a validar el JSON
   * completo y recalcula los valores: no usa lo que calculó el cliente.
   */
  on(ctx, socket, 'character:import', 'characterImport', limit, async (c, d) => {
    requirePermission(c.room, c.me, 'importCharacters', 'El DM no habilitó la importación de personajes.');
    const parsed = parseCreatorJson(d.json);
    if (!parsed.ok) throw new UserError(parsed.errors.join(' '));
    const ch = parsed.character;
    const data = {
      sourceJson: parsed.source as Prisma.InputJsonValue,
      sourceVersion: ch.sourceVersion,
      name: ch.name,
      surname: ch.surname,
      age: ch.age,
      level: ch.level,
      ego: ch.ego,
      stats: { stats: ch.stats, details: ch.statDetails } as unknown as Prisma.InputJsonValue,
      skills: ch.skills,
      story: ch.story,
      likes: ch.likes,
      dislikes: ch.dislikes,
      connections: ch.connections,
      goals: ch.goals,
      weapon: ch.weapon,
    };

    if (d.replaceCharacterId) {
      const existing = c.room.characters.get(d.replaceCharacterId);
      if (!existing) throw new UserError('El personaje a actualizar no existe.');
      if (!isDM(c.me) && !owns(c.me, existing)) throw new Forbidden('Solo puedes actualizar tus propios personajes.');
      if (!isDM(c.me) && c.room.settings.lockCharacterUpdates) throw new Forbidden('El DM bloqueó las actualizaciones de personajes durante esta sesión.');
      // Se conserva id, dueño, ficha del tablero y avatar: solo cambian los datos.
      const row = await c.persistence.run(c.room.id, () => prisma.character.update({ where: { id: existing.id }, data }));
      const view = toCharacterView(row);
      c.room.characters.set(view.id, view);
      c.io.to(c.room.id).emit('character:upsert', view);
      audit(c, 'character.update', { characterId: view.id, name: `${view.name} ${view.surname}` });
      return view;
    }

    const mine = [...c.room.characters.values()].filter((x) => x.ownerParticipantId === c.me.id).length;
    if (!isDM(c.me) && mine >= config.maxCharactersPerPlayer) throw new UserError(`Máximo ${config.maxCharactersPerPlayer} personajes por jugador.`);
    if (c.room.characters.size >= config.maxCharactersPerRoom) throw new UserError('La partida alcanzó el máximo de personajes.');
    const row = await c.persistence.run(c.room.id, () =>
      prisma.character.create({ data: { ...data, id: newId(), roomId: c.room.id, ownerParticipantId: c.me.id } }),
    );
    const view = toCharacterView(row);
    c.room.characters.set(view.id, view);
    c.io.to(c.room.id).emit('character:upsert', view);
    audit(c, 'character.import', { characterId: view.id, name: `${view.name} ${view.surname}` });
    return view;
  });

  on(ctx, socket, 'character:delete', 'characterDelete', limit, async (c, d) => {
    requireDM(c.me);
    const ch = c.room.characters.get(d.characterId);
    if (!ch) return null;
    await c.persistence.run(c.room.id, () => prisma.character.delete({ where: { id: ch.id } }));
    c.room.characters.delete(ch.id);
    for (const t of c.room.tokens.values()) if (t.characterId === ch.id) {
      c.room.tokens.delete(t.id);
      c.io.to(c.room.id).emit('token:removed', { tokenId: t.id });
    }
    c.io.to(c.room.id).emit('character:removed', { characterId: ch.id });
    audit(c, 'character.delete', { characterId: ch.id, name: `${ch.name} ${ch.surname}` });
    return null;
  });

  /** El DM reasigna el control de un personaje (p. ej. si el jugador perdió su sesión). */
  on(ctx, socket, 'character:reassign', 'characterReassign', limit, async (c, d) => {
    requireDM(c.me);
    const ch = c.room.characters.get(d.characterId);
    if (!ch) throw new UserError('El personaje no existe.');
    if (d.participantId && !c.room.participants.has(d.participantId)) throw new UserError('El participante no está en la partida.');
    const row = await c.persistence.run(c.room.id, () => prisma.character.update({ where: { id: ch.id }, data: { ownerParticipantId: d.participantId } }));
    const view = toCharacterView(row);
    c.room.characters.set(view.id, view);
    c.io.to(c.room.id).emit('character:upsert', view);
    audit(c, 'character.reassign', { characterId: ch.id, participantId: d.participantId });
    return null;
  });
}
