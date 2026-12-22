/**
 * Prueba de integración: servidor real + PostgreSQL + varios clientes Socket.IO.
 * Requiere TEST_DATABASE_URL (una base de datos vacía o de pruebas) y `npm run build:server`.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { DiceRollView, RoomState } from '@shared/index';

const DB = process.env.TEST_DATABASE_URL;
const PORT = 3199;
const URL_ = `http://localhost:${PORT}`;
const samuel = readFileSync(new URL('./fixtures/samuel.json', import.meta.url), 'utf8');
const leo = readFileSync(new URL('./fixtures/leo.json', import.meta.url), 'utf8');

let server: ChildProcess | null = null;
async function startServer() {
  server = spawn('node', ['server/dist/index.js'], {
    env: { ...process.env, DATABASE_URL: DB, DIRECT_URL: DB, PORT: String(PORT), CLIENT_ORIGIN: 'http://localhost:5173' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr?.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${URL_}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('el servidor no arrancó');
}
async function stopServer() {
  if (!server) return;
  const p = new Promise((r) => server!.once('exit', r));
  server.kill('SIGTERM');
  await p;
  server = null;
}

const post = async (path: string, body: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${URL_}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};

let aid = 0;
const nextAid = () => `test-action-${Date.now()}-${++aid}`;

interface Client {
  s: Socket;
  state: RoomState;
  events: { name: string; data: any }[];
  emit<T = any>(ev: string, payload?: any): Promise<{ ok: boolean; data?: T; error?: string }>;
  waitFor(name: string, pred?: (d: any) => boolean): Promise<any>;
}

function client(roomId: string, sessionToken: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const s = connect(URL_, { auth: { roomId, sessionToken }, transports: ['websocket'], reconnection: false });
    const events: Client['events'] = [];
    s.onAny((name, data) => events.push({ name, data }));
    const c: Client = {
      s,
      state: null as any,
      events,
      emit: (ev, payload) => new Promise((r) => (payload === undefined ? s.emit(ev, r) : s.emit(ev, payload, r))),
      waitFor: (name, pred = () => true) =>
        new Promise((r, j) => {
          const found = events.find((e) => e.name === name && pred(e.data));
          if (found) return r(found.data);
          const t = setTimeout(() => j(new Error(`timeout esperando ${name}`)), 4000);
          const h = (n: string, d: any) => {
            if (n === name && pred(d)) {
              clearTimeout(t);
              s.offAny(h);
              r(d);
            }
          };
          s.onAny(h);
        }),
    };
    s.once('state:full', (st) => {
      c.state = st;
      resolve(c);
    });
    s.once('connect_error', (e) => reject(e));
  });
}

describe.skipIf(!DB)('multijugador de punta a punta', () => {
  let roomId: string, inviteCode: string, adminKey: string, dmToken: string;
  let dm: Client, p1: Client, p2: Client;
  let p1Token: string, p2Token: string;
  let samuelId: string, tokenId: string;

  beforeAll(async () => {
    await startServer();
  });
  afterAll(async () => {
    [dm, p1, p2].forEach((c) => c?.s.close());
    await stopServer();
  });

  it('1-4. el DM crea la partida y los jugadores entran solo con un nombre', async () => {
    const r = await post('/rooms', { roomName: 'Final del torneo', displayName: 'Falco' });
    expect(r.status).toBe(201);
    ({ roomId, inviteCode, adminKey, sessionToken: dmToken } = r.body);
    expect(inviteCode).toMatch(/^[A-Za-z0-9_-]{20}$/);
    expect(adminKey.startsWith(roomId + '.')).toBe(true);

    const prev = await fetch(`${URL_}/api/invite/${inviteCode}`).then((x) => x.json());
    expect(prev).toMatchObject({ name: 'Final del torneo', dmName: 'Falco' });

    const j1 = await post(`/invite/${inviteCode}/join`, { displayName: 'Thiago' });
    const j2 = await post(`/invite/${inviteCode}/join`, { displayName: 'Thiago' }); // mismo nombre, identidad distinta
    expect(j1.status).toBe(201);
    expect(j1.body.participantId).not.toBe(j2.body.participantId);
    p1Token = j1.body.sessionToken;
    p2Token = j2.body.sessionToken;

    dm = await client(roomId, dmToken);
    p1 = await client(roomId, p1Token);
    p2 = await client(roomId, p2Token);
    expect(dm.state.me.role).toBe('DM');
    expect(p1.state.me.role).toBe('PLAYER');
    expect(p1.state.room.inviteCode).toBe(inviteCode);
    const parts = await dm.waitFor('participants', (ps) => ps.filter((x: any) => x.connected).length === 3);
    expect(parts).toHaveLength(3);
  });

  it('un nombre igual al del DM no da permisos de DM', async () => {
    const j = await post(`/invite/${inviteCode}/join`, { displayName: 'Falco' });
    const fake = await client(roomId, j.body.sessionToken);
    expect(fake.state.me.role).toBe('PLAYER');
    const r = await fake.emit('room:status', { actionId: nextAid(), status: 'LOCKED' });
    expect(r.ok).toBe(false);
    fake.s.close();
  });

  it('8-11. un jugador importa su JSON y todos lo ven con los valores del servidor', async () => {
    const r = await p1.emit('character:import', { actionId: nextAid(), json: samuel });
    expect(r.ok).toBe(true);
    samuelId = r.data.id;
    const seen = await p2.waitFor('character:upsert', (c) => c.id === samuelId);
    expect(seen.name).toBe('Samuel');
    expect(seen.stats.DRIBBLE).toBe(55);
    expect(seen.skills).toContain('regate-uno-contra-uno');
    expect(seen.ownerParticipantId).toBe(p1.state.me.participantId);
  });

  it('rechaza JSON manipulado', async () => {
    const data = JSON.parse(samuel);
    data.character.rolls[0].total = 120;
    const r = await p1.emit('character:import', { actionId: nextAid(), json: JSON.stringify(data) });
    expect(r.ok).toBe(false);
  });

  it('colocar, mover en tiempo real y soltar la ficha propia', async () => {
    const pl = await p1.emit('token:place', { actionId: nextAid(), characterId: samuelId, x: 0.3, y: 0.4 });
    expect(pl.ok).toBe(true);
    tokenId = pl.data.id;
    await p2.waitFor('token:upsert', (t) => t.id === tokenId);
    expect((await p1.emit('token:grab', { tokenId })).ok).toBe(true);
    p1.s.emit('token:move', { tokenId, x: 0.35, y: 0.42 });
    const mv = await p2.waitFor('token:moving', (m) => m.tokenId === tokenId && m.x === 0.35);
    expect(mv.y).toBe(0.42);
    const drop = await p1.emit('token:drop', { actionId: nextAid(), tokenId, x: 0.5, y: 0.5 });
    expect(drop.ok).toBe(true);
    await dm.waitFor('token:upsert', (t) => t.id === tokenId && t.x === 0.5);
  });

  it('bloquea movimientos no autorizados y respeta los permisos del DM', async () => {
    // p2 no es dueño de Samuel
    expect((await p2.emit('token:grab', { tokenId })).ok).toBe(false);
    expect((await p2.emit('token:drop', { actionId: nextAid(), tokenId, x: 0.1, y: 0.1 })).ok).toBe(false);
    // pelota: habilitada por defecto; el DM puede apagarla
    await dm.emit('room:permissions', { actionId: nextAid(), permissions: { moveBall: false } });
    await p2.waitFor('room:settings', (s) => s.permissions.moveBall === false);
    expect((await p2.emit('ball:drop', { actionId: nextAid(), x: 0.2, y: 0.2 })).ok).toBe(false);
    expect((await dm.emit('room:permissions', { actionId: nextAid(), permissions: { moveBall: true, moveTokens: false } })).ok).toBe(true);
    await p2.waitFor('room:settings', (s) => s.permissions.moveBall === true);
    expect((await p2.emit('ball:drop', { actionId: nextAid(), x: 0.2, y: 0.2 })).ok).toBe(true);
    expect((await p1.emit('token:grab', { tokenId })).ok).toBe(false);
    await dm.emit('room:permissions', { actionId: nextAid(), permissions: { moveTokens: true } });
  });

  it('dos usuarios no pueden arrastrar la misma ficha a la vez', async () => {
    expect((await dm.emit('token:grab', { tokenId })).ok).toBe(true);
    const r = await p1.emit('token:grab', { tokenId });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/moviendo/);
    await dm.emit('token:drop', { actionId: nextAid(), tokenId, x: 0.6, y: 0.5 });
    expect((await p1.emit('token:grab', { tokenId })).ok).toBe(true);
    await p1.emit('token:drop', { actionId: nextAid(), tokenId, x: 0.6, y: 0.55 });
  });

  it('12-14. tiradas generadas en el servidor, iguales para todos', async () => {
    const id = nextAid();
    const r = await p1.emit<DiceRollView>('dice:character', {
      actionId: id,
      characterId: samuelId,
      attribute: 'DRIBBLE',
      skillId: 'regate-uno-contra-uno',
      dieSides: 20,
      dieCount: 1,
      extraBonus: 1,
      action: 'Regate uno contra uno',
    });
    expect(r.ok).toBe(true);
    const roll = r.data!;
    expect(roll.modifier).toBe(2); // DRIBBLE 55
    expect(roll.proficiency).toBe(2); // nivel 3
    expect(roll.extraBonus).toBe(1);
    const die = roll.dice[0].results[0];
    expect(die).toBeGreaterThanOrEqual(1);
    expect(die).toBeLessThanOrEqual(20);
    expect(roll.total).toBe(die + 2 + 2 + 1);
    const seen = await p2.waitFor('roll:new', (x) => x.id === roll.id);
    expect(seen.total).toBe(roll.total);
    // reenviar la misma acción no crea otra tirada
    const again = await p1.emit<DiceRollView>('dice:character', { actionId: id, characterId: samuelId, attribute: 'DRIBBLE', skillId: 'regate-uno-contra-uno', dieSides: 20, extraBonus: 1 });
    expect(again.data!.id).toBe(roll.id);
    // Skill que no posee: sin competencia
    const noProf = await p1.emit<DiceRollView>('dice:character', { actionId: nextAid(), characterId: samuelId, attribute: 'DRIBBLE', skillId: 'fintas', dieSides: 20 });
    expect(noProf.data!.proficiency).toBe(0);
    // Skill de otro atributo: rechazada
    expect((await p1.emit('dice:character', { actionId: nextAid(), characterId: samuelId, attribute: 'SHOOT', skillId: 'fintas', dieSides: 20 })).ok).toBe(false);
    // otro jugador no puede tirar con Samuel
    expect((await p2.emit('dice:character', { actionId: nextAid(), characterId: samuelId, attribute: 'SHOOT', skillId: null, dieSides: 20 })).ok).toBe(false);
  });

  it('todos los dados y fórmulas manuales', async () => {
    for (const sides of [100, 20, 12, 10, 8, 6, 4]) {
      const r = await p2.emit<DiceRollView>('dice:manual', { actionId: nextAid(), formula: `3d${sides}+2`, extraBonus: 0 });
      expect(r.ok).toBe(true);
      const res = r.data!.dice[0].results;
      expect(res).toHaveLength(3);
      res.forEach((v) => expect(v >= 1 && v <= sides).toBe(true));
      expect(r.data!.total).toBe(res.reduce((a, b) => a + b, 0) + 2);
    }
    const bad = await p2.emit('dice:manual', { actionId: nextAid(), formula: '1d7' });
    expect(bad.ok).toBe(false);
  });

  it('tiradas simultáneas de varios jugadores', async () => {
    const all = await Promise.all([
      ...Array.from({ length: 5 }, () => p1.emit<DiceRollView>('dice:manual', { actionId: nextAid(), formula: '1d20' })),
      ...Array.from({ length: 5 }, () => p2.emit<DiceRollView>('dice:manual', { actionId: nextAid(), formula: '1d20' })),
    ]);
    expect(all.every((r) => r.ok)).toBe(true);
    expect(new Set(all.map((r) => r.data!.id)).size).toBe(10);
  });

  it('actualizar personaje conserva posición y dueño; el DM puede bloquearlo', async () => {
    const data = JSON.parse(samuel);
    data.character.nivel = 5;
    const r = await p1.emit('character:import', { actionId: nextAid(), json: JSON.stringify(data), replaceCharacterId: samuelId });
    expect(r.ok).toBe(true);
    expect(r.data.id).toBe(samuelId);
    expect(r.data.level).toBe(5);
    const st = await p1.emit<RoomState>('room:sync');
    expect(st.data!.tokens.find((t) => t.characterId === samuelId)).toMatchObject({ x: 0.6, y: 0.55 });
    await dm.emit('room:settings', { actionId: nextAid(), lockCharacterUpdates: true });
    const blocked = await p1.emit('character:import', { actionId: nextAid(), json: samuel, replaceCharacterId: samuelId });
    expect(blocked.ok).toBe(false);
    await dm.emit('room:settings', { actionId: nextAid(), lockCharacterUpdates: false });
    // p2 no puede reemplazar el personaje de p1
    expect((await p2.emit('character:import', { actionId: nextAid(), json: leo, replaceCharacterId: samuelId })).ok).toBe(false);
  });

  it('retirar la ficha no borra al personaje', async () => {
    const st = (await dm.emit<RoomState>('room:sync')).data!;
    const tk = st.tokens.find((t) => t.characterId === samuelId)!;
    expect((await p1.emit('token:remove', { actionId: nextAid(), tokenId: tk.id })).ok).toBe(true);
    const st2 = (await dm.emit<RoomState>('room:sync')).data!;
    expect(st2.tokens.find((t) => t.characterId === samuelId)).toBeUndefined();
    expect(st2.characters.find((c) => c.id === samuelId)).toBeTruthy();
    const pl = await p1.emit('token:place', { actionId: nextAid(), characterId: samuelId, x: 0.7, y: 0.3 });
    tokenId = pl.data.id;
  });

  it('marcadores y dibujos con permisos', async () => {
    expect((await p2.emit('marker:add', { actionId: nextAid(), kind: 'objetivo', x: 0.9, y: 0.5, label: 'Arco' })).ok).toBe(false);
    expect((await dm.emit('marker:add', { actionId: nextAid(), kind: 'objetivo', x: 0.9, y: 0.5, label: 'Arco' })).ok).toBe(true);
    await p2.waitFor('markers', (m) => m.length === 1);
    expect((await p2.emit('drawing:add', { actionId: nextAid(), kind: 'arrow', points: [[0.1, 0.1], [0.5, 0.5]], color: '#1f8bff', width: 0.4 })).ok).toBe(false);
    expect((await dm.emit('drawing:add', { actionId: nextAid(), kind: 'path', points: [[0.1, 0.1], [0.2, 0.3], [0.5, 0.5]], color: '#1f8bff', width: 0.4 })).ok).toBe(true);
    await p1.waitFor('drawings', (d) => d.length === 1);
  });

  it('validación de eventos: payload malformado', async () => {
    const r = await p1.emit('token:drop', { actionId: nextAid(), tokenId, x: 5, y: -1 });
    expect(r.ok).toBe(false);
    const r2 = await p1.emit('dice:manual', { formula: '1d20' }); // sin actionId
    expect(r2.ok).toBe(false);
  });

  it('16. reconexión: el jugador recupera su identidad y el estado actual', async () => {
    const me = p1.state.me.participantId;
    p1.s.close();
    await dm.waitFor('participants', (ps) => ps.find((x: any) => x.id === me)?.connected === false);
    p1 = await client(roomId, p1Token);
    expect(p1.state.me.participantId).toBe(me);
    expect(p1.state.tokens.find((t) => t.id === tokenId)).toBeTruthy();
    expect(p1.state.rolls.length).toBeGreaterThan(5);
  });

  it('el DM expulsa a un jugador y su sesión deja de valer', async () => {
    const pid = p2.state.me.participantId;
    const ended = p2.waitFor('session:ended');
    expect((await dm.emit('participant:kick', { actionId: nextAid(), participantId: pid })).ok).toBe(true);
    expect((await ended).reason).toBe('kicked');
    await expect(client(roomId, p2Token)).rejects.toThrow();
  });

  it('el DM bloquea nuevas incorporaciones', async () => {
    await dm.emit('room:status', { actionId: nextAid(), status: 'LOCKED' });
    const j = await post(`/invite/${inviteCode}/join`, { displayName: 'Tarde' });
    expect(j.status).toBe(403);
    await dm.emit('room:status', { actionId: nextAid(), status: 'OPEN' });
  });

  it('el DM limpia el historial visible sin borrar tiradas', async () => {
    expect((await p1.emit('history:clear', { actionId: nextAid() })).ok).toBe(false);
    expect((await dm.emit('history:clear', { actionId: nextAid() })).ok).toBe(true);
    await p1.waitFor('history:cleared');
  });

  it('5. el DM recupera el control con su credencial privada', async () => {
    const bad = await post('/recover', { adminKey: roomId + '.' + 'x'.repeat(43) });
    expect(bad.status).toBe(401);
    const ended = dm.waitFor('session:ended');
    const r = await post('/recover', { adminKey });
    expect(r.status).toBe(200);
    await ended;
    dmToken = r.body.sessionToken;
    dm = await client(roomId, dmToken);
    expect(dm.state.me.role).toBe('DM');
  });

  it('puntos de guardado: guardar, cambiar y cargar', async () => {
    expect((await dm.emit('snapshot:save', { actionId: nextAid(), label: 'Saque inicial' })).ok).toBe(true);
    const snaps = await dm.waitFor('snapshots', (s) => s.length === 1);
    await dm.emit('ball:drop', { actionId: nextAid(), x: 0.9, y: 0.9 });
    await dm.emit('marker:add', { actionId: nextAid(), kind: 'zona', x: 0.2, y: 0.2 });
    expect((await dm.emit('snapshot:load', { actionId: nextAid(), snapshotId: snaps[0].id })).ok).toBe(true);
    const { board } = await p1.waitFor('board:full');
    expect(board.markers).toHaveLength(1);
  });

  it('15. reinicio del servidor: todo sigue guardado en PostgreSQL', async () => {
    await dm.emit('room:field', { actionId: nextAid(), field: { length: 65, width: 45 } });
    await dm.emit('room:save', { actionId: nextAid() });
    const before = (await dm.emit<RoomState>('room:sync')).data!;
    [dm, p1].forEach((c) => c.s.close());
    await stopServer();
    await startServer();
    dm = await client(roomId, dmToken);
    p1 = await client(roomId, p1Token);
    const after = dm.state;
    expect(after.board.fieldSettings.length).toBe(65);
    expect(after.characters.map((c) => c.id)).toEqual(before.characters.map((c) => c.id));
    expect(after.tokens.map((t) => [t.characterId, t.x, t.y])).toEqual(before.tokens.map((t) => [t.characterId, t.x, t.y]));
    expect(after.board.markers).toEqual(before.board.markers);
    expect(after.board.drawings).toEqual(before.board.drawings);
    expect(p1.state.me.role).toBe('PLAYER');
  });

  it('duplicar partida', async () => {
    const r = await fetch(`${URL_}/api/rooms/${roomId}/duplicate`, { method: 'POST', headers: { Authorization: `Bearer ${dmToken}`, 'X-Room-Id': roomId } });
    expect(r.status).toBe(201);
    const d = (await r.json()) as any;
    const copy = await client(d.roomId, d.sessionToken);
    expect(copy.state.room.name).toContain('(copia)');
    expect(copy.state.characters).toHaveLength(dm.state.characters.length);
    copy.s.close();
    const nope = await fetch(`${URL_}/api/rooms/${roomId}/duplicate`, { method: 'POST', headers: { Authorization: `Bearer ${p1Token}`, 'X-Room-Id': roomId } });
    expect(nope.status).toBe(403);
  });

  it('imágenes: solo se aceptan imágenes reales', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
    const h = { Authorization: `Bearer ${p1Token}`, 'X-Room-Id': roomId };
    const fake = await fetch(`${URL_}/api/characters/${samuelId}/avatar`, { method: 'PUT', headers: { ...h, 'Content-Type': 'image/png' }, body: '<svg onload=alert(1)>' });
    expect(fake.status).toBe(415);
    const ok = await fetch(`${URL_}/api/characters/${samuelId}/avatar`, { method: 'PUT', headers: { ...h, 'Content-Type': 'image/png' }, body: png });
    expect(ok.status).toBe(200);
    const { avatarUrl } = (await ok.json()) as any;
    const img = await fetch(URL_ + avatarUrl);
    expect(img.headers.get('content-type')).toBe('image/png');
  });
});
