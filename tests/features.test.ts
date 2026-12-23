/** Nuevas funcionalidades: marcador, categorías, trazos, críticos, pelota y aislamiento entre salas. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DiceRollView, RoomState } from '@shared/index';
import { client, DB, makeServer, nextAid, type Client } from './helpers';

const srv = makeServer(3198);
const samuel = readFileSync(new URL('./fixtures/samuel.json', import.meta.url), 'utf8');
const leo = readFileSync(new URL('./fixtures/leo.json', import.meta.url), 'utf8');

describe.skipIf(!DB)('nuevas funcionalidades', () => {
  let roomId: string, inviteCode: string, dmToken: string, p1Token: string, p2Token: string;
  let dm: Client, p1: Client, p2: Client, other: Client;
  let samuelId: string, leoId: string, samuelToken: string, leoToken: string;

  beforeAll(async () => {
    await srv.start();
    const r = await srv.post('/rooms', { roomName: 'Features', displayName: 'Falco' });
    ({ roomId, inviteCode, sessionToken: dmToken } = r.body);
    p1Token = (await srv.post(`/invite/${inviteCode}/join`, { displayName: 'Maty' })).body.sessionToken;
    p2Token = (await srv.post(`/invite/${inviteCode}/join`, { displayName: 'Thiago' })).body.sessionToken;
    dm = await client(srv.base, roomId, dmToken);
    p1 = await client(srv.base, roomId, p1Token);
    p2 = await client(srv.base, roomId, p2Token);
    samuelId = (await p1.emit('character:import', { actionId: nextAid(), json: samuel })).data.id;
    leoId = (await p2.emit('character:import', { actionId: nextAid(), json: leo })).data.id;
    samuelToken = (await p1.emit('token:place', { actionId: nextAid(), characterId: samuelId, x: 0.4, y: 0.5 })).data.id;
    leoToken = (await p2.emit('token:place', { actionId: nextAid(), characterId: leoId, x: 0.6, y: 0.5 })).data.id;
    // Otra sala, para comprobar aislamiento.
    const o = await srv.post('/rooms', { roomName: 'Otra sala', displayName: 'Otro' });
    other = await client(srv.base, o.body.roomId, o.body.sessionToken);
  });
  afterAll(async () => {
    [dm, p1, p2, other].forEach((c) => c?.s.close());
    await srv.stop();
  });

  it('salas nuevas: pelota y trazos habilitados para todos por defecto', () => {
    expect(dm.state.room.settings.permissions.moveBall).toBe(true);
    expect(dm.state.room.settings.permissions.traces).toBe(true);
    expect(dm.state.scoreboard).toEqual({ homeName: 'Local', awayName: 'Visitante', goals: [] });
    expect(dm.state.categories).toEqual([]);
  });

  describe('marcador y goles', () => {
    let goalId: string;
    it('solo el DM registra goles; todos ven el marcador', async () => {
      expect((await p1.emit('goal:add', { actionId: nextAid(), team: 'HOME', scorerCharacterId: samuelId })).ok).toBe(false);
      expect((await dm.emit('score:teams', { actionId: nextAid(), homeName: 'Blue Lock', awayName: 'U-20' })).ok).toBe(true);
      const r = await dm.emit('goal:add', { actionId: nextAid(), team: 'HOME', scorerCharacterId: samuelId });
      expect(r.ok).toBe(true);
      goalId = r.data.id;
      expect(r.data.scorerName).toBe('Samuel Ríos');
      const sb = await p2.waitFor('scoreboard', (s) => s.goals.length === 1 && s.homeName === 'Blue Lock');
      expect(sb.goals[0]).toMatchObject({ team: 'HOME', scorerCharacterId: samuelId });
      await dm.emit('goal:add', { actionId: nextAid(), team: 'AWAY', scorerCharacterId: null, scorerName: 'Shidou (NPC)' });
      expect((await dm.emit('goal:add', { actionId: nextAid(), team: 'AWAY', scorerCharacterId: null, scorerName: '  ' })).ok).toBe(false);
    });
    it('el DM corrige y elimina goles', async () => {
      expect((await dm.emit('goal:update', { actionId: nextAid(), goalId, team: 'AWAY', scorerCharacterId: leoId })).ok).toBe(true);
      const sb = await p1.waitFor('scoreboard', (s) => s.goals.find((g: any) => g.id === goalId)?.team === 'AWAY');
      expect(sb.goals.filter((g: any) => g.team === 'AWAY')).toHaveLength(2);
      expect((await p2.emit('goal:remove', { actionId: nextAid(), goalId })).ok).toBe(false);
      expect((await dm.emit('goal:remove', { actionId: nextAid(), goalId })).ok).toBe(true);
      await p1.waitFor('scoreboard', (s) => s.goals.length === 1);
    });
    it('asistencia opcional: personaje, nombre libre o ninguna; no puede ser el mismo autor', async () => {
      const r = await dm.emit('goal:add', { actionId: nextAid(), team: 'HOME', scorerCharacterId: samuelId, assistCharacterId: leoId });
      expect(r.ok).toBe(true);
      expect(r.data).toMatchObject({ scorerName: 'Samuel Ríos', assistCharacterId: leoId, assistName: 'Leo Vega' });
      expect((await dm.emit('goal:add', { actionId: nextAid(), team: 'HOME', scorerCharacterId: samuelId, assistCharacterId: samuelId })).ok).toBe(false);
      expect((await p1.emit('goal:update', { actionId: nextAid(), goalId: r.data.id, team: 'HOME', scorerCharacterId: samuelId })).ok).toBe(false);
      const u = await dm.emit('goal:update', { actionId: nextAid(), goalId: r.data.id, team: 'HOME', scorerCharacterId: samuelId, assistName: 'Bachira (NPC)' });
      expect(u.data).toMatchObject({ assistCharacterId: null, assistName: 'Bachira (NPC)' });
      const sb = await p2.waitFor('scoreboard', (x) => x.goals.some((g: any) => g.assistName === 'Bachira (NPC)'));
      expect(sb.goals.find((g: any) => g.id === r.data.id).assistName).toBe('Bachira (NPC)');
      const n = await dm.emit('goal:update', { actionId: nextAid(), goalId: r.data.id, team: 'HOME', scorerCharacterId: samuelId });
      expect(n.data).toMatchObject({ assistCharacterId: null, assistName: '' });
      expect((await dm.emit('goal:remove', { actionId: nextAid(), goalId: r.data.id })).ok).toBe(true);
      await p1.waitFor('scoreboard', (x) => x.goals.length === 1);
    });

    it('la otra sala no recibe el marcador', () => {
      expect(other.events.some((e) => e.name === 'scoreboard')).toBe(false);
    });
  });

  describe('categorías', () => {
    let a: string, b: string;
    it('solo el DM crea, renombra y ordena; todos lo ven', async () => {
      expect((await p1.emit('category:create', { actionId: nextAid(), name: 'Equipo A' })).ok).toBe(false);
      a = (await dm.emit('category:create', { actionId: nextAid(), name: 'Equipo A' })).data.id;
      b = (await dm.emit('category:create', { actionId: nextAid(), name: 'NPCs' })).data.id;
      expect((await dm.emit('category:rename', { actionId: nextAid(), categoryId: b, name: 'Equipo B' })).ok).toBe(true);
      expect((await dm.emit('category:reorder', { actionId: nextAid(), order: [b, a] })).ok).toBe(true);
      const cats = await p2.waitFor('categories', (c) => c.length === 2 && c[0].id === b && c[0].name === 'Equipo B');
      expect(cats.map((c: any) => c.name)).toEqual(['Equipo B', 'Equipo A']);
      expect((await dm.emit('category:reorder', { actionId: nextAid(), order: [a] })).ok).toBe(false);
    });
    it('mover una ficha de categoría no cambia dueño, posición ni permisos', async () => {
      expect((await p1.emit('character:category', { actionId: nextAid(), characterId: samuelId, categoryId: a })).ok).toBe(false);
      expect((await dm.emit('character:category', { actionId: nextAid(), characterId: samuelId, categoryId: a })).ok).toBe(true);
      const ch = await p2.waitFor('character:upsert', (c) => c.id === samuelId && c.categoryId === a);
      expect(ch.ownerParticipantId).toBe(p1.state.me.participantId);
      const st = (await p1.emit<RoomState>('room:sync')).data!;
      expect(st.tokens.find((t) => t.id === samuelToken)).toMatchObject({ x: 0.4, y: 0.5 });
      expect((await p1.emit('token:grab', { tokenId: samuelToken })).ok).toBe(true);
      await p1.emit('token:drop', { actionId: nextAid(), tokenId: samuelToken, x: 0.4, y: 0.5 });
    });
    it('borrar la categoría deja la ficha en «Sin categoría» sin borrar al personaje', async () => {
      expect((await dm.emit('category:delete', { actionId: nextAid(), categoryId: a })).ok).toBe(true);
      await p1.waitFor('character:upsert', (c) => c.id === samuelId && c.categoryId === null);
      const st = (await dm.emit<RoomState>('room:sync')).data!;
      expect(st.characters.find((c) => c.id === samuelId)).toBeTruthy();
      expect(st.categories.map((c) => c.id)).toEqual([b]);
    });
  });

  describe('movimiento conjunto ficha + pelota', () => {
    it('un jugador mueve su ficha y la pelota juntas; todos lo ven', async () => {
      expect((await p1.emit('token:grab', { tokenId: samuelToken })).ok).toBe(true);
      p1.s.emit('token:move', { tokenId: samuelToken, x: 0.45, y: 0.5 });
      p1.s.emit('ball:move', { x: 0.47, y: 0.5 });
      await p2.waitFor('token:moving', (m) => m.tokenId === samuelToken && m.x === 0.45);
      await p2.waitFor('ball:moving', (m) => m.x === 0.47);
      const [t, b] = await Promise.all([
        p1.emit('token:drop', { actionId: nextAid(), tokenId: samuelToken, x: 0.5, y: 0.5 }),
        p1.emit('ball:drop', { actionId: nextAid(), x: 0.52, y: 0.5 }),
      ]);
      expect(t.ok && b.ok).toBe(true);
      await dm.waitFor('ball:update', (x) => x.x === 0.52);
    });
    it('seleccionar la pelota no permite mover fichas ajenas', async () => {
      expect((await p1.emit('token:grab', { tokenId: leoToken })).ok).toBe(false);
      expect((await p1.emit('token:drop', { actionId: nextAid(), tokenId: leoToken, x: 0.1, y: 0.1 })).ok).toBe(false);
    });
    it('el DM puede apagar el permiso de la pelota', async () => {
      await dm.emit('room:permissions', { actionId: nextAid(), permissions: { moveBall: false } });
      await p1.waitFor('room:settings', (s) => s.permissions.moveBall === false);
      expect((await p1.emit('ball:drop', { actionId: nextAid(), x: 0.3, y: 0.3 })).ok).toBe(false);
      await dm.emit('room:permissions', { actionId: nextAid(), permissions: { moveBall: true } });
    });
  });

  describe('trazos temporales', () => {
    it('se reenvían a la sala y el servidor los borra a los 4 s del fin', async () => {
      const start = Date.now();
      p1.s.emit('trace:draw', { traceId: 'tr-1', points: [[0.1, 0.1], [0.2, 0.2]], color: '#5cc8ff' });
      const pts = await p2.waitFor('trace:points', (t) => t.id.endsWith(':tr-1'));
      expect(pts.points).toHaveLength(2);
      expect(pts.participantId).toBe(p1.state.me.participantId);
      p1.s.emit('trace:end', { traceId: 'tr-1' });
      const removed = await p2.waitFor('trace:remove', (t) => t.id === pts.id, 6000);
      expect(removed.id).toBe(pts.id);
      const elapsed = Date.now() - start;
      expect(elapsed).toBeGreaterThanOrEqual(3900);
      expect(elapsed).toBeLessThan(5500);
      await p1.waitFor('trace:remove', (t) => t.id === pts.id);
      expect(other.events.some((e) => e.name.startsWith('trace:'))).toBe(false);
    }, 10000);
    it('rechaza coordenadas fuera del campo y respeta el permiso', async () => {
      p1.s.emit('trace:draw', { traceId: 'tr-bad', points: [[5, -1]], color: '#5cc8ff' });
      await dm.emit('room:permissions', { actionId: nextAid(), permissions: { traces: false } });
      await p1.waitFor('room:settings', (s) => s.permissions.traces === false);
      p1.s.emit('trace:draw', { traceId: 'tr-off', points: [[0.3, 0.3]], color: '#5cc8ff' });
      await new Promise((r) => setTimeout(r, 300));
      expect(p2.events.some((e) => e.name === 'trace:points' && /tr-(bad|off)$/.test(e.data.id))).toBe(false);
      await dm.emit('room:permissions', { actionId: nextAid(), permissions: { traces: true } });
    });
  });

  describe('tiradas visibles y críticos', () => {
    it('todas las tiradas llevan "critical" calculado con el dado natural', async () => {
      const seen: DiceRollView[] = [];
      for (let i = 0; i < 60; i++) {
        const r = await p1.emit<DiceRollView>('dice:character', { actionId: nextAid(), characterId: samuelId, attribute: 'SHOOT', skillId: null, dieSides: 20, extraBonus: -3 });
        seen.push(r.data!);
      }
      for (const r of seen) {
        const nat = r.dice[0].results[0];
        expect(r.critical).toBe(nat === 20 ? 'nat20' : nat === 1 ? 'nat1' : null);
      }
      const multi = await p1.emit<DiceRollView>('dice:manual', { actionId: nextAid(), formula: '2d20' });
      expect(multi.data!.critical).toBeNull();
      const other6 = await p1.emit<DiceRollView>('dice:manual', { actionId: nextAid(), formula: '1d6' });
      expect(other6.data!.critical).toBeNull();
      // Todos reciben la misma tirada con el mismo id (sirve para no reproducir dos veces).
      const last = seen[seen.length - 1];
      const got = await dm.waitFor('roll:new', (x) => x.id === last.id);
      expect(got.critical).toBe(last.critical);
    }, 20000);
  });

  it('reconexión y reinicio: marcador y categorías se recuperan', async () => {
    [dm, p1, p2].forEach((c) => c.s.close());
    await srv.stop();
    await srv.start();
    p1 = await client(srv.base, roomId, p1Token);
    expect(p1.state.scoreboard.homeName).toBe('Blue Lock');
    expect(p1.state.scoreboard.goals).toHaveLength(1);
    expect(p1.state.categories.map((c) => c.name)).toEqual(['Equipo B']);
    dm = await client(srv.base, roomId, dmToken);
    p2 = await client(srv.base, roomId, p2Token);
  });

  it('duplicar copia categorías y equipos, con el marcador en 0', async () => {
    const r = await fetch(`${srv.base}/api/rooms/${roomId}/duplicate`, { method: 'POST', headers: { Authorization: `Bearer ${dmToken}`, 'X-Room-Id': roomId } });
    const d = (await r.json()) as any;
    const copy = await client(srv.base, d.roomId, d.sessionToken);
    expect(copy.state.categories.map((c) => c.name)).toEqual(['Equipo B']);
    expect(copy.state.scoreboard).toMatchObject({ homeName: 'Blue Lock', goals: [] });
    copy.s.close();
  });
});
