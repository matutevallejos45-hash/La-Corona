import type { RoomState } from '@shared/index';
import { Brand } from '../../components/Brand';
import { CopyButton } from '../../components/CopyButton';
import type { RoomApi } from '../../hooks/useRoom';
import { inviteLink, navigate } from '../../services/router';
import { ConnectionBadge } from './ConnectionBadge';
import { useState } from 'react';

const STATUS: Record<string, string> = { OPEN: 'Abierta', LOCKED: 'Entrada bloqueada', CLOSED: 'Cerrada' };

/** Sala de espera antes del tablero. */
export function Lobby({ room, state, adminKey, onEnter }: { room: RoomApi; state: RoomState; adminKey?: string; onEnter: () => void }) {
  const isDM = state.me.role === 'DM';
  const link = inviteLink(state.room.inviteCode);
  const [showKey, setShowKey] = useState(false);
  return (
    <div className="home">
      <header className="home-head">
        <button className="link-btn" onClick={() => navigate('/')}>
          <Brand small />
        </button>
        <ConnectionBadge connection={room.connection} />
      </header>
      <main className="lobby">
        <section className="card lobby-main">
          <p className="eyebrow">Sala de espera · {STATUS[state.room.status]}</p>
          <h1 className="huge">{state.room.name}</h1>
          <p className="muted">
            DM: <b className="gold">{state.room.dmName}</b> · Entras como <b>{state.me.displayName}</b> ({isDM ? 'DM' : 'Jugador'})
          </p>
          <div className="invite-box">
            <small className="muted">Enlace de invitación</small>
            <code>{link}</code>
            <div className="row">
              <CopyButton text={link} label="Copiar enlace" className="btn" />
              <span className="muted small">Código: {state.room.inviteCode}</span>
            </div>
          </div>
          {isDM && adminKey && (
            <div className="invite-box secret">
              <small className="gold">Credencial privada de DM (no la compartas)</small>
              <p className="muted small">Sirve para recuperar el control desde otro navegador. Guárdala en un lugar seguro.</p>
              {showKey ? <code>{adminKey}</code> : <code>••••••••••••••••••••••••</code>}
              <div className="row">
                <button className="btn btn-ghost" onClick={() => setShowKey((v) => !v)}>
                  {showKey ? 'Ocultar' : 'Mostrar'}
                </button>
                <CopyButton text={adminKey} label="Copiar credencial" className="btn btn-ghost" />
              </div>
            </div>
          )}
          <button className="btn btn-gold btn-lg" onClick={onEnter}>
            Ingresar al tablero
          </button>
        </section>
        <section className="card">
          <p className="eyebrow">Participantes ({state.participants.length})</p>
          <ul className="people">
            {state.participants.map((p) => (
              <li key={p.id}>
                <i className={`dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Conectado' : 'Desconectado'} />
                <span>{p.displayName}</span>
                {p.role === 'DM' && <em className="tag">DM</em>}
                {p.id === state.me.participantId && <em className="tag tag-blue">Tú</em>}
                <small className="muted">{p.connected ? 'Conectado' : 'Desconectado'}</small>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
