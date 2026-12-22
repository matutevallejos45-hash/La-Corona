import { spawn, type ChildProcess } from 'node:child_process';
import { io as connect, type Socket } from 'socket.io-client';
import type { RoomState } from '@shared/index';

export const DB = process.env.TEST_DATABASE_URL;

export function makeServer(port: number) {
  const base = `http://localhost:${port}`;
  let server: ChildProcess | null = null;
  async function start() {
    server = spawn('node', ['server/dist/index.js'], {
      env: { ...process.env, DATABASE_URL: DB, DIRECT_URL: DB, PORT: String(port), CLIENT_ORIGIN: 'http://localhost:5173' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server.stderr?.on('data', (d) => process.stderr.write(d));
    for (let i = 0; i < 50; i++) {
      try {
        if ((await fetch(`${base}/api/health`)).ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('el servidor no arrancó');
  }
  async function stop() {
    if (!server) return;
    const p = new Promise((r) => server!.once('exit', r));
    server.kill('SIGTERM');
    await p;
    server = null;
  }
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${base}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };
  return { base, start, stop, post };
}

let aid = 0;
export const nextAid = () => `test-action-${Date.now()}-${++aid}`;

export interface Client {
  s: Socket;
  state: RoomState;
  events: { name: string; data: any }[];
  emit<T = any>(ev: string, payload?: any): Promise<{ ok: boolean; data?: T; error?: string }>;
  waitFor(name: string, pred?: (d: any) => boolean, ms?: number): Promise<any>;
}

export function client(base: string, roomId: string, sessionToken: string): Promise<Client> {
  return new Promise((resolve, reject) => {
    const s = connect(base, { auth: { roomId, sessionToken }, transports: ['websocket'], reconnection: false });
    const events: Client['events'] = [];
    s.onAny((name, data) => events.push({ name, data }));
    const c: Client = {
      s,
      state: null as any,
      events,
      emit: (ev, payload) => new Promise((r) => (payload === undefined ? s.emit(ev, r) : s.emit(ev, payload, r))),
      waitFor: (name, pred = () => true, ms = 4000) =>
        new Promise((r, j) => {
          const found = events.find((e) => e.name === name && pred(e.data));
          if (found) return r(found.data);
          const t = setTimeout(() => j(new Error(`timeout esperando ${name}`)), ms);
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
