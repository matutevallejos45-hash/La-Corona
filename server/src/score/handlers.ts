import { newId } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { toGoalView } from '../database/mappers';
import { requireDM } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';

const MAX_GOALS = 200;

/** Autor del gol: un personaje de la sala o un nombre escrito por el DM. */
function resolveScorer(c: Ctx, scorerCharacterId: string | null, scorerName: string) {
  if (scorerCharacterId) {
    const ch = c.room.characters.get(scorerCharacterId);
    if (!ch) throw new UserError('El personaje que marcó no existe en esta partida.');
    return { scorerCharacterId: ch.id, scorerName: `${ch.name} ${ch.surname}`.trim() };
  }
  const name = scorerName.trim();
  if (!name) throw new UserError('Indica quién marcó el gol.');
  return { scorerCharacterId: null, scorerName: name.slice(0, 80) };
}

function emitScoreboard(c: Ctx) {
  c.io.to(c.room.id).emit('scoreboard', c.room.scoreboard);
}

/** Marcador y goles: solo el DM los modifica; todos los ven. Se guardan en PostgreSQL. */
export function registerScoreHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean) {
  on(ctx, socket, 'score:teams', 'scoreTeams', limit, async (c, d) => {
    requireDM(c.me);
    await c.persistence.run(c.room.id, () =>
      prisma.scoreboard.upsert({
        where: { roomId: c.room.id },
        create: { roomId: c.room.id, homeName: d.homeName, awayName: d.awayName },
        update: { homeName: d.homeName, awayName: d.awayName },
      }),
    );
    c.room.scoreboard = { ...c.room.scoreboard, homeName: d.homeName, awayName: d.awayName };
    emitScoreboard(c);
    return null;
  });

  on(ctx, socket, 'goal:add', 'goalAdd', limit, async (c, d) => {
    requireDM(c.me);
    if (c.room.scoreboard.goals.length >= MAX_GOALS) throw new UserError('Se alcanzó el máximo de goles registrados.');
    const scorer = resolveScorer(c, d.scorerCharacterId, d.scorerName);
    const row = await c.persistence.run(c.room.id, () => prisma.goal.create({ data: { id: newId(), roomId: c.room.id, team: d.team, ...scorer } }));
    const goal = toGoalView(row);
    c.room.scoreboard = { ...c.room.scoreboard, goals: [...c.room.scoreboard.goals, goal] };
    emitScoreboard(c);
    audit(c, 'goal.add', { goalId: goal.id, team: goal.team, scorer: goal.scorerName });
    return goal;
  });

  on(ctx, socket, 'goal:update', 'goalUpdate', limit, async (c, d) => {
    requireDM(c.me);
    if (!c.room.scoreboard.goals.some((g) => g.id === d.goalId)) throw new UserError('El gol no existe.');
    const scorer = resolveScorer(c, d.scorerCharacterId, d.scorerName);
    const row = await c.persistence.run(c.room.id, () => prisma.goal.update({ where: { id: d.goalId }, data: { team: d.team, ...scorer } }));
    const goal = toGoalView(row);
    c.room.scoreboard = { ...c.room.scoreboard, goals: c.room.scoreboard.goals.map((g) => (g.id === goal.id ? goal : g)) };
    emitScoreboard(c);
    audit(c, 'goal.update', { goalId: goal.id, team: goal.team, scorer: goal.scorerName });
    return goal;
  });

  on(ctx, socket, 'goal:remove', 'goalRemove', limit, async (c, d) => {
    requireDM(c.me);
    const goal = c.room.scoreboard.goals.find((g) => g.id === d.goalId);
    if (!goal) return null;
    await c.persistence.run(c.room.id, () => prisma.goal.deleteMany({ where: { id: d.goalId, roomId: c.room.id } }));
    c.room.scoreboard = { ...c.room.scoreboard, goals: c.room.scoreboard.goals.filter((g) => g.id !== d.goalId) };
    emitScoreboard(c);
    audit(c, 'goal.remove', { goalId: goal.id, team: goal.team, scorer: goal.scorerName });
    return null;
  });
}
