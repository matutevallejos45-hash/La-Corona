/** Tarjetas amarillas/rojas y efectos de sonido del DM. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cardStatus, type RoomState, type SanctionView } from '@shared/index';
import { client, DB, makeServer, nextAid, type Client } from './helpers';

const srv = makeServer(3197);
const samuel = readFileSync(new URL('./fixtures/samuel.json', import.meta.url), 'utf8');
const leo = readFileSync(new URL('./fixtures/leo.json', import.meta.url), 'utf8');
const count = (c: Client, name: string, pred: (d: any) => boolean = () => true) => c.events.filter((e) => e.name === name && pred(e.data)).length;

describe.skipIf(!DB)('tarjetas y sonidos', () => {
  let roomId: string, dmToken: string, p1Token: string;
  let dm: Client, p1: Client, p2: Client, other: Client;
  let samuelId: string, leoId: string, samuelToken: string;

  beforeAll(async () => {
    await srv.start();
    const r = await srv.post('/rooms', { roomName: 'Tarjetas', displayName: 'Falco' });
    roomId = r.body.roomId;
    dmToken = r.body.sessionToken;
    p1Token = (await srv.post(`/invite/${r.body.inviteCode}/join`, { displayName: 'Maty' })).body.sessionToken;
    const p2Token = (await srv.post(`/invite/${r.body.inviteCode}/join`, { displayName: 'Thiago' })).body.sessionToken;
    dm = await client(srv.base, roomId, dmToken);
    p1 = await client(srv.base, roomId, p1Token);
    p2 = await client(srv.base, roomId, p2Token);
    samuelId = (await p1.emit('character:import', { actionId: nextAid(), json: samuel })).data.id;
    leoId = (await p2.emit('character:import', { actionId: nextAid(), json: leo })).data.id;
    samuelToken = (await p1.emit('token:place', { actionId: nextAid(), characterId: samuelId, x: 0.4, y: 0.5 })).data.id;
    const o = await srv.post('/rooms', { roomName: 'Otra', displayName: 'Otro' });
    other = await client(srv.base, o.body.roomId, o.body.sessionToken);
  });
  afterAll(async () => {
    [dm, p1, p2, other].forEach((c) => c?.s.close());
    await srv.stop();
  });

  it('10. un jugador no puede aplicar, retirar ni reiniciar tarjetas', async () => {
    expect((await p1.emit('card:give', { actionId: nextAid(), characterId: leoId, kind: 'YELLOW' })).ok).toBe(false);
    expect((await p1.emit('card:give', { actionId: nextAid(), characterId: samuelId, kind: 'RED' })).ok).toBe(false);
    expect((await p1.emit('card:clearAll', { actionId: nextAid() })).ok).toBe(false);
    expect(p1.state.sanctions).toEqual([]);
  });

  it('1-3. el DM aplica una amarilla: todos reciben el estado y el anuncio', async () => {
    const r = await dm.emit('card:give', { actionId: nextAid(), characterId: samuelId, kind: 'YELLOW', reason: 'Entrada fuerte' });
    expect(r.ok).toBe(true);
    expect(r.data.cause).toBe('YELLOW');
    for (const c of [dm, p1, p2]) {
      const a = await c.waitFor('card:announce', (x) => x.cause === 'YELLOW');
      expect(a).toMatchObject({ kind: 'YELLOW', characterName: 'Samuel Ríos', ownerName: 'Maty', reason: 'Entrada fuerte' });
      const s: SanctionView[] = await c.waitFor('sanctions', (x) => x.length === 1);
      expect(cardStatus(s, samuelId)).toEqual({ yellows: 1, red: null });
      expect(s[0]).toMatchObject({ type: 'YELLOW', characterId: samuelId, ownerParticipantId: p1.state.me.participantId, dmParticipantId: dm.state.me.participantId });
    }
  });

  it('4-6. segunda amarilla ⇒ roja por acumulación; el historial conserva las dos amarillas', async () => {
    const r = await dm.emit('card:give', { actionId: nextAid(), characterId: samuelId, kind: 'YELLOW' });
    expect(r.data.cause).toBe('SECOND_YELLOW');
    const a = await p2.waitFor('card:announce', (x) => x.cause === 'SECOND_YELLOW');
    expect(a.kind).toBe('RED');
    const s: SanctionView[] = await p1.waitFor('sanctions', (x) => x.length === 3);
    expect(s.map((x) => x.type)).toEqual(['YELLOW', 'YELLOW', 'RED_SECOND_YELLOW']);
    expect(s[2].causeId).toBe(s[1].id);
    expect(cardStatus(s, samuelId)).toEqual({ yellows: 2, red: 'SECOND_YELLOW' });
    // Ya expulsado: no se puede sancionar de nuevo.
    expect((await dm.emit('card:give', { actionId: nextAid(), characterId: samuelId, kind: 'RED' })).ok).toBe(false);
  });

  it('7-8. roja directa, distinta de la roja por acumulación', async () => {
    const r = await dm.emit('card:give', { actionId: nextAid(), characterId: leoId, kind: 'RED', reason: 'Agresión' });
    expect(r.data.cause).toBe('DIRECT');
    const s: SanctionView[] = await p1.waitFor('sanctions', (x) => x.length === 4);
    expect(s[3].type).toBe('RED_DIRECT');
    await p1.waitFor('card:announce', (x) => x.cause === 'DIRECT');
    expect(cardStatus(s, leoId)).toEqual({ yellows: 0, red: 'DIRECT' });
    expect(cardStatus(s, samuelId).red).toBe('SECOND_YELLOW');
  });

  it('20. reintentar la misma acción no duplica la sanción ni el anuncio', async () => {
    const before = count(p1, 'card:announce');
    const aid = nextAid();
    const r1 = await dm.emit('card:revoke', { actionId: aid, sanctionId: (await dm.emit<RoomState>('room:sync')).data!.sanctions[3].id, note: 'Error' });
    const r2 = await dm.emit('card:revoke', { actionId: aid, sanctionId: 'x'.repeat(10), note: 'Error' });
    expect(r1.ok && r2.ok).toBe(true);
    const st = (await dm.emit<RoomState>('room:sync')).data!;
    expect(st.sanctions.filter((s) => s.revokedAt)).toHaveLength(1);
    expect(cardStatus(st.sanctions, leoId).red).toBeNull();
    // Volver a aplicarla (para las pruebas siguientes) con el mismo actionId dos veces: una sola sanción.
    const aid2 = nextAid();
    await dm.emit('card:give', { actionId: aid2, characterId: leoId, kind: 'RED' });
    await dm.emit('card:give', { actionId: aid2, characterId: leoId, kind: 'RED' });
    await new Promise((r) => setTimeout(r, 200));
    expect(count(p1, 'card:announce') - before).toBe(1);
    const st2 = (await dm.emit<RoomState>('room:sync')).data!;
    expect(st2.sanctions.filter((s) => s.characterId === leoId && s.type === 'RED_DIRECT' && !s.revokedAt)).toHaveLength(1);
  });

  it('corregir: retirar la roja por acumulación deja una sola amarilla y queda registrado', async () => {
    const st = (await dm.emit<RoomState>('room:sync')).data!;
    const red2 = st.sanctions.find((s) => s.type === 'RED_SECOND_YELLOW')!;
    expect((await p1.emit('card:revoke', { actionId: nextAid(), sanctionId: red2.id })).ok).toBe(false);
    expect((await dm.emit('card:revoke', { actionId: nextAid(), sanctionId: red2.id, note: 'No era falta' })).ok).toBe(true);
    const s: SanctionView[] = await p2.waitFor('sanctions', (x) => x.find((y: SanctionView) => y.id === red2.id)?.revokedAt);
    expect(cardStatus(s, samuelId)).toEqual({ yellows: 1, red: null });
    expect(s.filter((x) => x.characterId === samuelId && x.revokedAt).map((x) => x.type).sort()).toEqual(['RED_SECOND_YELLOW', 'YELLOW']);
    expect(s.find((x) => x.id === red2.id)!.revokeNote).toBe('No era falta');
  });

  it('limpiar historial de un personaje: quita solo las retiradas, solo el DM, y no vuelven al reiniciar', async () => {
    expect((await p1.emit('card:clearHistory', { actionId: nextAid(), characterId: samuelId })).ok).toBe(false);
    const r = await dm.emit('card:clearHistory', { actionId: nextAid(), characterId: samuelId });
    expect(r.data.count).toBe(2);
    const n = count(p2, 'sanctions');
    await new Promise((r) => setTimeout(r, 200));
    expect(count(p2, 'sanctions')).toBeGreaterThanOrEqual(n);
    const s = p2.events.filter((e) => e.name === 'sanctions').at(-1)!.data as SanctionView[];
    expect(s.filter((x) => x.characterId === samuelId).map((x) => x.type)).toEqual(['YELLOW']);
    expect(cardStatus(s, samuelId)).toEqual({ yellows: 1, red: null });
    // Las de otro personaje no se tocan.
    expect(s.some((x) => x.characterId === leoId && x.revokedAt)).toBe(true);
  });

  it('9. la sanción sigue asociada a la ficha cuando se mueve', async () => {
    expect((await p1.emit('token:grab', { tokenId: samuelToken })).ok).toBe(true);
    expect((await p1.emit('token:drop', { actionId: nextAid(), tokenId: samuelToken, x: 0.7, y: 0.2 })).ok).toBe(true);
    const st = (await p2.emit<RoomState>('room:sync')).data!;
    expect(st.tokens.find((t) => t.id === samuelToken)).toMatchObject({ x: 0.7, y: 0.2, characterId: samuelId });
    expect(cardStatus(st.sanctions, samuelId).yellows).toBe(1);
  });

  it('11-16. sonidos: solo el DM; todos reciben el efecto una vez; el marcador no cambia', async () => {
    const goalsBefore = (await dm.emit<RoomState>('room:sync')).data!.scoreboard.goals.length;
    expect((await p1.emit('sound:play', { actionId: nextAid(), effect: 'whistle' })).ok).toBe(false);
    const w = await dm.emit('sound:play', { actionId: nextAid(), effect: 'whistle' });
    const g = await dm.emit('sound:play', { actionId: nextAid(), effect: 'goal' });
    expect(w.ok && g.ok).toBe(true);
    for (const c of [dm, p1, p2]) {
      expect((await c.waitFor('sound', (x) => x.id === w.data.id)).effect).toBe('whistle');
      expect((await c.waitFor('sound', (x) => x.id === g.data.id)).effect).toBe('goal');
    }
    // Repetible, y un reintento con el mismo actionId no lo duplica.
    const aid = nextAid();
    await dm.emit('sound:play', { actionId: aid, effect: 'whistle' });
    await dm.emit('sound:play', { actionId: aid, effect: 'whistle' });
    await new Promise((r) => setTimeout(r, 200));
    expect(count(p2, 'sound')).toBe(3);
    expect(count(p2, 'scoreboard')).toBe(0);
    expect((await dm.emit<RoomState>('room:sync')).data!.scoreboard.goals.length).toBe(goalsBefore);
    expect(() => p1.s.emit('sound:play', { actionId: nextAid(), effect: 'bocina' })).not.toThrow();
  });

  it('19. otra sala no recibe sanciones, anuncios ni sonidos', () => {
    expect(other.events.some((e) => ['sanctions', 'card:announce', 'sound'].includes(e.name))).toBe(false);
    expect(other.state.sanctions).toEqual([]);
  });

  it('17-18. reconexión y reinicio del backend: las sanciones se restauran y no se repiten anuncios', async () => {
    const p1b = await client(srv.base, roomId, p1Token);
    expect(cardStatus(p1b.state.sanctions, samuelId).yellows).toBe(1);
    expect(cardStatus(p1b.state.sanctions, leoId).red).toBe('DIRECT');
    p1b.s.close();
    [dm, p1, p2].forEach((c) => c.s.close());
    await srv.stop();
    await srv.start();
    p1 = await client(srv.base, roomId, p1Token);
    expect(cardStatus(p1.state.sanctions, samuelId)).toEqual({ yellows: 1, red: null });
    expect(cardStatus(p1.state.sanctions, leoId).red).toBe('DIRECT');
    expect(p1.state.sanctions.filter((s) => s.revokedAt).length).toBe(1);
    expect(p1.state.sanctions.filter((s) => s.characterId === samuelId)).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 300));
    expect(count(p1, 'card:announce') + count(p1, 'sound')).toBe(0);
    dm = await client(srv.base, roomId, dmToken);
    expect((await dm.emit('card:clearAll', { actionId: nextAid() })).data.count).toBe(2);
    const s: SanctionView[] = await p1.waitFor('sanctions', (x) => x.every((y: SanctionView) => y.revokedAt));
    expect(s.length).toBe(p1.state.sanctions.length);
    p2 = dm;
  });
});
