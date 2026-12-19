import { useState } from 'react';
import { DEFAULT_FIELD, FIELD_LIMITS, FIELD_PRESETS, PERMISSION_KEYS, PERMISSION_LABELS, type RoomState } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { CopyButton } from '../../components/CopyButton';
import { api } from '../../services/api';
import { inviteLink, navigate } from '../../services/router';
import { sessions } from '../../services/sessions';

const STATUS: Record<string, string> = { OPEN: 'Abierta', LOCKED: 'Entrada bloqueada', CLOSED: 'Cerrada' };

export function ParticipantsPanel({ state, room }: { state: RoomState; room: RoomApi }) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const link = inviteLink(state.room.inviteCode);
  return (
    <div className="stack">
      <div className="invite-box">
        <small className="muted">Enlace de invitación</small>
        <code>{link}</code>
        <CopyButton text={link} label="Copiar enlace" />
      </div>
      <ul className="people">
        {state.participants.map((p) => {
          const chars = state.characters.filter((c) => c.ownerParticipantId === p.id);
          return (
            <li key={p.id}>
              <i className={`dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Conectado' : 'Desconectado'} />
              <span>
                {p.displayName}
                {chars.length > 0 && <small className="muted"> · {chars.map((c) => c.name).join(', ')}</small>}
              </span>
              {p.role === 'DM' && <em className="tag">DM</em>}
              {p.id === state.me.participantId && <em className="tag tag-blue">Tú</em>}
              {isDM && p.role !== 'DM' && (
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    if (confirm(`¿Expulsar a ${p.displayName}? Su sesión dejará de valer. Sus personajes se conservan.`))
                      void room.send('participant:kick', { participantId: p.id }).then((r) => (r.ok ? toast(`${p.displayName} fue expulsado.`) : toast(r.error, 'error')));
                  }}
                >
                  Expulsar
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PermissionsPanel({ state, room }: { state: RoomState; room: RoomApi }) {
  const toast = useToast();
  const perms = state.room.settings.permissions;
  return (
    <div className="stack">
      <p className="muted small">Qué pueden hacer los jugadores. El servidor aplica estas reglas a cada acción.</p>
      {PERMISSION_KEYS.map((k) => (
        <label key={k} className="switch">
          <input type="checkbox" checked={perms[k]} onChange={(e) => void room.send('room:permissions', { permissions: { [k]: e.target.checked } }).then((r) => !r.ok && toast(r.error, 'error'))} />
          <span className="slider" />
          <span>{PERMISSION_LABELS[k]}</span>
        </label>
      ))}
      <label className="switch">
        <input
          type="checkbox"
          checked={state.room.settings.lockCharacterUpdates}
          onChange={(e) => void room.send('room:settings', { lockCharacterUpdates: e.target.checked }).then((r) => !r.ok && toast(r.error, 'error'))}
        />
        <span className="slider" />
        <span>Bloquear actualizaciones de fichas (reimportar JSON)</span>
      </label>
    </div>
  );
}

export function FieldPanel({ state, room }: { state: RoomState; room: RoomApi }) {
  const toast = useToast();
  const f = state.board.fieldSettings;
  const set = (field: Record<string, unknown>) => void room.send('room:field', { field }).then((r) => !r.ok && toast(r.error, 'error'));
  const [len, setLen] = useState(f.length);
  const [wid, setWid] = useState(f.width);
  return (
    <div className="stack">
      <p className="muted small">Las posiciones se guardan en coordenadas normalizadas: cambiar las medidas no mueve a nadie de su lugar relativo.</p>
      <label className="field">
        <span>Medidas preestablecidas</span>
        <select
          value={FIELD_PRESETS.find((p) => p.length === f.length && p.width === f.width)?.id ?? ''}
          onChange={(e) => {
            const p = FIELD_PRESETS.find((x) => x.id === e.target.value);
            if (p) {
              setLen(p.length);
              setWid(p.width);
              set({ length: p.length, width: p.width });
            }
          }}
        >
          <option value="">Personalizado</option>
          {FIELD_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid2">
        <label className="field">
          <span>Largo (m)</span>
          <input type="number" min={FIELD_LIMITS.minLength} max={FIELD_LIMITS.maxLength} value={len} onChange={(e) => setLen(Number(e.target.value))} onBlur={() => set({ length: len })} />
        </label>
        <label className="field">
          <span>Ancho (m)</span>
          <input type="number" min={FIELD_LIMITS.minWidth} max={FIELD_LIMITS.maxWidth} value={wid} onChange={(e) => setWid(Number(e.target.value))} onBlur={() => set({ width: wid })} />
        </label>
      </div>
      <p className="muted small">Proporción actual: {(f.length / f.width).toFixed(2)} : 1</p>
      <label className="field">
        <span>Tamaño visual del campo ({Math.round(f.visualScale * 100)}%)</span>
        <input type="range" min={0.5} max={2} step={0.05} defaultValue={f.visualScale} onPointerUp={(e) => set({ visualScale: Number((e.target as HTMLInputElement).value) })} />
      </label>
      <label className="field">
        <span>Tamaño de las fichas ({f.tokenRadius.toFixed(1)} m)</span>
        <input type="range" min={0.6} max={5} step={0.1} defaultValue={f.tokenRadius} onPointerUp={(e) => set({ tokenRadius: Number((e.target as HTMLInputElement).value) })} />
      </label>
      <div className="grid2">
        <label className="field">
          <span>Color de líneas</span>
          <input type="color" value={f.lineColor} onChange={(e) => set({ lineColor: e.target.value })} />
        </label>
        <label className="field">
          <span>Color del césped</span>
          <input type="color" value={f.grassColor} onChange={(e) => set({ grassColor: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span>Grosor de líneas</span>
        <input type="range" min={0.05} max={1} step={0.01} defaultValue={f.lineWidth} onPointerUp={(e) => set({ lineWidth: Number((e.target as HTMLInputElement).value) })} />
      </label>
      <label className="switch">
        <input type="checkbox" checked={f.stripes} onChange={(e) => set({ stripes: e.target.checked })} />
        <span className="slider" />
        <span>Franjas del césped</span>
      </label>
      <label className="switch">
        <input type="checkbox" checked={f.showAreas} onChange={(e) => set({ showAreas: e.target.checked })} />
        <span className="slider" />
        <span>Mostrar áreas y arcos</span>
      </label>
      <button
        className="btn btn-ghost"
        onClick={() => {
          setLen(DEFAULT_FIELD.length);
          setWid(DEFAULT_FIELD.width);
          set({ ...DEFAULT_FIELD });
        }}
      >
        Restablecer campo
      </button>
    </div>
  );
}

export function GamePanel({ state, room, adminKey }: { state: RoomState; room: RoomApi; adminKey?: string }) {
  const toast = useToast();
  const [label, setLabel] = useState('');
  const [name, setName] = useState(state.room.name);
  const status = state.room.status;
  const send = (ev: Parameters<RoomApi['send']>[0], p: Record<string, unknown> = {}, ok?: string) =>
    room.send(ev, p).then((r) => (r.ok ? ok && toast(ok, 'ok') : toast(r.error, 'error')));

  async function duplicate() {
    const s = sessions.get(state.room.id);
    try {
      const r = await api.duplicate(state.room.id, s!.sessionToken);
      sessions.save({ roomId: r.roomId, sessionToken: r.sessionToken, adminKey: r.adminKey, inviteCode: r.inviteCode, name: `${state.room.name} (copia)`, role: 'DM' });
      toast('Partida duplicada. Abriendo la copia…', 'ok');
      navigate(`/p/${r.roomId}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  return (
    <div className="stack">
      <label className="field">
        <span>Nombre de la partida</span>
        <div className="row">
          <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <button className="btn" disabled={!name.trim() || name === state.room.name} onClick={() => void send('room:rename', { name }, 'Nombre actualizado.')}>
            Guardar
          </button>
        </div>
      </label>

      <div className="sub-card">
        <h3 className="section-title">Estado: {STATUS[status]}</h3>
        <div className="actions-row">
          {status !== 'OPEN' && (
            <button className="btn" onClick={() => void send('room:status', { status: 'OPEN' }, 'Partida abierta.')}>
              {status === 'CLOSED' ? 'Reabrir partida' : 'Permitir nuevas entradas'}
            </button>
          )}
          {status === 'OPEN' && (
            <button className="btn" onClick={() => void send('room:status', { status: 'LOCKED' }, 'Entrada bloqueada.')}>
              Bloquear nuevas incorporaciones
            </button>
          )}
          {status !== 'CLOSED' && (
            <button className="btn btn-danger" onClick={() => confirm('¿Cerrar la partida? Los jugadores saldrán. Los datos se conservan y puedes reabrirla.') && void send('room:status', { status: 'CLOSED' }, 'Partida cerrada.')}>
              Cerrar partida
            </button>
          )}
        </div>
      </div>

      <div className="sub-card">
        <h3 className="section-title">Guardar y cargar</h3>
        <p className="muted small">La partida se guarda sola tras cada cambio. Puedes forzar un guardado o crear puntos de guardado del tablero (campo, fichas, pelota, marcadores y dibujos).</p>
        <div className="actions-row">
          <button className="btn" onClick={() => void send('room:save', {}, 'Partida guardada.')}>
            Guardar ahora
          </button>
          <button className="btn btn-ghost" onClick={() => void duplicate()}>
            Duplicar partida
          </button>
        </div>
        <div className="row">
          <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Nombre del punto (opcional)" />
          <button className="btn" onClick={() => void send('snapshot:save', { label }, 'Punto de guardado creado.').then(() => setLabel(''))}>
            Crear punto
          </button>
        </div>
        <ul className="snap-list">
          {state.snapshots.map((s) => (
            <li key={s.id}>
              <div>
                <b>{s.label}</b>
                <small className="muted">{new Date(s.createdAt).toLocaleString('es-AR')}</small>
              </div>
              <button className="btn btn-sm" onClick={() => confirm(`¿Cargar «${s.label}»? El tablero actual se reemplaza.`) && void send('snapshot:load', { snapshotId: s.id }, 'Tablero cargado.')}>
                Cargar
              </button>
              <button className="icon-btn" title="Borrar" onClick={() => void send('snapshot:delete', { snapshotId: s.id })}>
                ✕
              </button>
            </li>
          ))}
          {state.snapshots.length === 0 && <li className="muted small">Sin puntos de guardado.</li>}
        </ul>
        <p className="muted small">
          Otras partidas: <button className="link-btn gold" onClick={() => navigate('/')}>Mis partidas</button>
        </p>
      </div>

      {adminKey && (
        <div className="sub-card secret">
          <h3 className="section-title">Credencial privada de DM</h3>
          <p className="muted small">Te permite recuperar el control desde otro navegador. No la compartas: no es el enlace de invitación.</p>
          <CopyButton text={adminKey} label="Copiar credencial" className="btn btn-ghost" />
        </div>
      )}
    </div>
  );
}
