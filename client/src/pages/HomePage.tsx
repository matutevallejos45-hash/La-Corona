import { useEffect, useState } from 'react';
import { Brand } from '../components/Brand';
import { api, type RoomSummary } from '../services/api';
import { navigate } from '../services/router';
import { sessions } from '../services/sessions';
import { useToast } from '../hooks/useToasts';

const STATUS: Record<string, string> = { OPEN: 'Abierta', LOCKED: 'Entrada bloqueada', CLOSED: 'Cerrada' };

export function HomePage() {
  const toast = useToast();
  const [roomName, setRoomName] = useState('');
  const [dmName, setDmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [adminKey, setAdminKey] = useState('');
  const [mine, setMine] = useState<RoomSummary[] | null>(null);

  useEffect(() => {
    const list = sessions.all().filter((s) => s.sessionToken);
    if (!list.length) return setMine([]);
    api
      .summary(list.map((s) => ({ roomId: s.roomId, sessionToken: s.sessionToken })))
      .then((r) => setMine(r.rooms))
      .catch(() => setMine([]));
  }, []);

  const recoverable = sessions.all().filter((s) => s.adminKey && !s.sessionToken);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.createRoom(roomName, dmName);
      sessions.save({ roomId: r.roomId, sessionToken: r.sessionToken, adminKey: r.adminKey, inviteCode: r.inviteCode, name: roomName.trim(), role: 'DM' });
      navigate(`/p/${r.roomId}`);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function recover(key: string) {
    setBusy(true);
    try {
      const r = await api.recover(key.trim());
      sessions.save({ roomId: r.roomId, sessionToken: r.sessionToken, adminKey: key.trim(), inviteCode: r.inviteCode, role: 'DM' });
      toast('Control de DM recuperado.', 'ok');
      navigate(`/p/${r.roomId}`);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home">
      <header className="home-head">
        <Brand />
      </header>
      <main className="home-grid">
        <section className="card hero">
          <p className="eyebrow">Director de juego</p>
          <h1>Crear partida</h1>
          <p className="muted">Crea la sala, comparte el enlace y tus jugadores entran solo con su nombre.</p>
          <form onSubmit={create} className="stack">
            <label className="field">
              <span>Nombre de la partida</span>
              <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={60} placeholder="Ej.: Selección sub-20 · Partido 3" required />
            </label>
            <label className="field">
              <span>Tu nombre (DM)</span>
              <input value={dmName} onChange={(e) => setDmName(e.target.value)} maxLength={32} placeholder="Ej.: Falco" required />
            </label>
            <button className="btn btn-gold btn-lg" disabled={busy}>
              Crear partida
            </button>
          </form>
        </section>

        <section className="card">
          <p className="eyebrow">En este navegador</p>
          <h2>Mis partidas</h2>
          {mine === null && <p className="muted">Cargando…</p>}
          {mine?.length === 0 && <p className="muted">Todavía no entraste a ninguna partida desde este navegador.</p>}
          <ul className="room-list">
            {mine?.map((r) => (
              <li key={r.roomId} className={r.valid ? '' : 'invalid'}>
                <div>
                  <b>{r.name ?? sessions.get(r.roomId)?.name ?? 'Partida'}</b>
                  <small className="muted">
                    {r.valid ? `${r.role === 'DM' ? 'DM' : 'Jugador'} · ${r.displayName} · ${STATUS[r.status ?? ''] ?? ''}` : r.reason}
                  </small>
                </div>
                {r.valid ? (
                  <button className="btn" onClick={() => navigate(`/p/${r.roomId}`)}>
                    Cargar
                  </button>
                ) : sessions.get(r.roomId)?.adminKey ? (
                  <button className="btn" onClick={() => recover(sessions.get(r.roomId)!.adminKey!)}>
                    Recuperar
                  </button>
                ) : (
                  <button className="btn btn-ghost" onClick={() => (sessions.remove(r.roomId, false), setMine((m) => m?.filter((x) => x.roomId !== r.roomId) ?? null))}>
                    Quitar
                  </button>
                )}
              </li>
            ))}
            {recoverable.map((s) => (
              <li key={s.roomId}>
                <div>
                  <b>{s.name ?? 'Partida'}</b>
                  <small className="muted">DM · sesión cerrada</small>
                </div>
                <button className="btn" onClick={() => recover(s.adminKey!)}>
                  Recuperar
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <p className="eyebrow">Recuperar control</p>
          <h2>Soy el DM de una partida</h2>
          <p className="muted">Pega la credencial privada de DM que guardaste al crear la partida.</p>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void recover(adminKey);
            }}
          >
            <input value={adminKey} onChange={(e) => setAdminKey(e.target.value)} placeholder="Credencial de DM" autoComplete="off" spellCheck={false} />
            <button className="btn" disabled={busy || adminKey.trim().length < 20}>
              Recuperar control
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
