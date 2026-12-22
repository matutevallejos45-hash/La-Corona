import { newId } from '../auth/tokens';
import { prisma } from '../database/prisma';
import { toCharacterView } from '../database/mappers';
import { requireDM } from '../permissions';
import { audit, on, UserError, type AppSocket, type Ctx } from '../sockets/context';

const MAX_CATEGORIES = 30;

function emitCategories(c: Ctx) {
  c.io.to(c.room.id).emit('categories', c.room.categories);
}

/**
 * Categorías para organizar las fichas. Solo organizan la lista: no cambian
 * permisos, dueño ni posición en el campo. Solo el DM las administra.
 */
export function registerCategoryHandlers(socket: AppSocket, ctx: () => Ctx | null, limit: () => boolean) {
  on(ctx, socket, 'category:create', 'categoryCreate', limit, async (c, d) => {
    requireDM(c.me);
    if (c.room.categories.length >= MAX_CATEGORIES) throw new UserError(`Máximo ${MAX_CATEGORIES} categorías.`);
    const sortOrder = c.room.categories.reduce((m, x) => Math.max(m, x.sortOrder), -1) + 1;
    const row = await c.persistence.run(c.room.id, () => prisma.category.create({ data: { id: newId(), roomId: c.room.id, name: d.name, sortOrder } }));
    c.room.categories = [...c.room.categories, { id: row.id, name: row.name, sortOrder: row.sortOrder }];
    emitCategories(c);
    return { id: row.id };
  });

  on(ctx, socket, 'category:rename', 'categoryRename', limit, async (c, d) => {
    requireDM(c.me);
    if (!c.room.categories.some((x) => x.id === d.categoryId)) throw new UserError('La categoría no existe.');
    await c.persistence.run(c.room.id, () => prisma.category.update({ where: { id: d.categoryId }, data: { name: d.name } }));
    c.room.categories = c.room.categories.map((x) => (x.id === d.categoryId ? { ...x, name: d.name } : x));
    emitCategories(c);
    return null;
  });

  /** Borrar una categoría deja sus fichas en «Sin categoría»: no borra personajes. */
  on(ctx, socket, 'category:delete', 'categoryDelete', limit, async (c, d) => {
    requireDM(c.me);
    const cat = c.room.categories.find((x) => x.id === d.categoryId);
    if (!cat) return null;
    await c.persistence.run(c.room.id, () =>
      prisma.$transaction([
        prisma.character.updateMany({ where: { roomId: c.room.id, categoryId: cat.id }, data: { categoryId: null } }),
        prisma.category.delete({ where: { id: cat.id } }),
      ]),
    );
    c.room.categories = c.room.categories.filter((x) => x.id !== cat.id);
    for (const ch of c.room.characters.values()) {
      if (ch.categoryId === cat.id) {
        const next = { ...ch, categoryId: null };
        c.room.characters.set(ch.id, next);
        c.io.to(c.room.id).emit('character:upsert', next);
      }
    }
    emitCategories(c);
    audit(c, 'category.delete', { categoryId: cat.id, name: cat.name });
    return null;
  });

  on(ctx, socket, 'category:reorder', 'categoryReorder', limit, async (c, d) => {
    requireDM(c.me);
    const ids = new Set(c.room.categories.map((x) => x.id));
    if (d.order.length !== ids.size || !d.order.every((id) => ids.has(id)) || new Set(d.order).size !== ids.size) {
      throw new UserError('El orden de categorías no coincide con las categorías actuales.');
    }
    await c.persistence.run(c.room.id, () =>
      prisma.$transaction(d.order.map((id, i) => prisma.category.update({ where: { id }, data: { sortOrder: i } }))),
    );
    const byId = new Map(c.room.categories.map((x) => [x.id, x]));
    c.room.categories = d.order.map((id, i) => ({ ...byId.get(id)!, sortOrder: i }));
    emitCategories(c);
    return null;
  });

  /** Mueve una ficha a otra categoría (una sola a la vez; null = «Sin categoría»). */
  on(ctx, socket, 'character:category', 'characterCategory', limit, async (c, d) => {
    requireDM(c.me);
    const ch = c.room.characters.get(d.characterId);
    if (!ch) throw new UserError('El personaje no existe.');
    if (d.categoryId && !c.room.categories.some((x) => x.id === d.categoryId)) throw new UserError('La categoría no existe.');
    const row = await c.persistence.run(c.room.id, () => prisma.character.update({ where: { id: ch.id }, data: { categoryId: d.categoryId } }));
    const view = toCharacterView(row);
    c.room.characters.set(view.id, view);
    c.io.to(c.room.id).emit('character:upsert', view);
    return null;
  });
}
