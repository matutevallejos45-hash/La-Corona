import { useEffect, useState } from 'react';
import { Brand } from '../components/Brand';
import { api, type InvitePreview } from '../services/api';
import { navigate } from '../services/router';
import { sessions } from '../services/sessions';
import { useToast } from '../hooks/useToasts';

/** Entrada por enlace: pide solo un nombre. Si este navegador ya tiene sesión, entra directo. */
export function InvitePage({ code }: { code: string }) {
  const toast = useToast();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const existing = sessions.byInvite(code);
    api
      .invite(code)
      .then(async (p) => {
        const s = existing?.sessionToken ? existing : sessions.get(p.roomId);
        if (s?.sessionToken) {
          try {
            await api.summary([{ roomId: p.roomId, sessionToken: s.sessionToken }]).then((r) => {
              if (r.rooms[0]?.valid) navigate(`/p/${p.roomId}`, true);
              else setPreview(p);
            });
            return;
          } catch {
            /* sigue al formulario */
          }
        }
        setPreview(p);
      })
      .catch((e) => setError((e as Error).message));
  }, [code]);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.join(code, name);
      sessions.save({ roomId: r.roomId, sessionToken: r.sessionToken, inviteCode: code, name: preview?.name, role: 'PLAYER' });
      navigate(`/p/${r.roomId}`, true);
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home center">
      <div className="card join-card">
        <Brand />
        {error && (
          <>
            <h1>Enlace no válido</h1>
            <p className="muted">{error}</p>
            <button className="btn" onClick={() => navigate('/')}>
              Ir al inicio
            </button>
          </>
        )}
        {!error && !preview && <p className="muted">Cargando invitación…</p>}
        {preview && (
          <>
            <p className="eyebrow">Te invitaron a</p>
            <h1>{preview.name}</h1>
            <p className="muted">DM: {preview.dmName}</p>
            {preview.status !== 'OPEN' ? (
              <p className="warn">{preview.status === 'LOCKED' ? 'El DM bloqueó la entrada de nuevos participantes.' : 'La partida está cerrada.'}</p>
            ) : (
              <form onSubmit={join} className="stack">
                <label className="field">
                  <span>Tu nombre de usuario</span>
                  <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={32} placeholder="Ej.: Thiago" required />
                </label>
                <button className="btn btn-gold btn-lg" disabled={busy || !name.trim()}>
                  Entrar a la sala
                </button>
              </form>
            )}
            <div className="mini-list">
              <small className="muted">En la sala ({preview.participants.length})</small>
              <ul>
                {preview.participants.map((p, i) => (
                  <li key={i}>
                    <i className={`dot ${p.connected ? 'on' : ''}`} /> {p.displayName} {p.role === 'DM' && <em className="tag">DM</em>}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
