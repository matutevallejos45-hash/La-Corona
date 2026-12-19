import { MARKER_KINDS, MARKER_LABELS, type RoomState } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { DRAW_COLORS, TOOL_LABELS, type Tool, type ToolOptions } from '../board/tools';

export function ToolsPanel({
  state,
  room,
  tool,
  options,
  setOptions,
  canMarkers,
  canDraw,
}: {
  state: RoomState;
  room: RoomApi;
  tool: Tool;
  options: ToolOptions;
  setOptions: (o: ToolOptions) => void;
  canMarkers: boolean;
  canDraw: boolean;
}) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const ball = state.board.ball;
  return (
    <div className="stack">
      <p className="muted small">
        Herramienta activa: <b>{TOOL_LABELS[tool]}</b>. Cada herramienta tiene su modo: mientras dibujas no se mueven las fichas.
      </p>
      <div className="sub-card">
        <h3 className="section-title">Color y trazo</h3>
        <div className="swatches">
          {DRAW_COLORS.map((c) => (
            <button key={c} className={`swatch ${options.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setOptions({ ...options, color: c })} aria-label={`Color ${c}`} />
          ))}
        </div>
        <label className="field">
          <span>Grosor ({options.width.toFixed(1)})</span>
          <input type="range" min={0.1} max={1.5} step={0.1} value={options.width} onChange={(e) => setOptions({ ...options, width: Number(e.target.value) })} />
        </label>
        {!canDraw && <p className="muted small">El DM no habilitó el dibujo para los jugadores.</p>}
      </div>
      <div className="sub-card">
        <h3 className="section-title">Marcadores</h3>
        <div className="grid2">
          <label className="field">
            <span>Tipo</span>
            <select value={options.markerKind} onChange={(e) => setOptions({ ...options, markerKind: e.target.value as ToolOptions['markerKind'] })}>
              {MARKER_KINDS.map((k) => (
                <option key={k} value={k}>
                  {MARKER_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Etiqueta</span>
            <input value={options.markerLabel} maxLength={40} onChange={(e) => setOptions({ ...options, markerLabel: e.target.value })} placeholder="Opcional" />
          </label>
        </div>
        {!canMarkers && <p className="muted small">El DM no habilitó los marcadores para los jugadores.</p>}
        <ul className="marker-list">
          {state.board.markers.map((m) => (
            <li key={m.id}>
              <i style={{ background: m.color }} />
              <span>
                {MARKER_LABELS[m.kind]}
                {m.label ? ` · ${m.label}` : ''}
              </span>
              {m.kind === 'zona' && canMarkers && (
                <input
                  type="range"
                  min={1}
                  max={20}
                  step={0.5}
                  defaultValue={m.radius}
                  title="Radio de la zona"
                  onPointerUp={(e) => void room.send('marker:update', { markerId: m.id, radius: Number((e.target as HTMLInputElement).value) })}
                />
              )}
              {canMarkers && (
                <button className="icon-btn" title="Borrar marcador" onClick={() => void room.send('marker:remove', { markerId: m.id }).then((r) => !r.ok && toast(r.error, 'error'))}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {isDM && (
        <div className="sub-card">
          <h3 className="section-title">Pelota y dibujos</h3>
          <div className="actions-row">
            <button className="btn" onClick={() => void room.send('ball:visibility', { visible: !ball.visible })}>
              {ball.visible ? 'Ocultar pelota' : 'Mostrar pelota'}
            </button>
            <button className="btn" onClick={() => void room.send('ball:drop', { x: 0.5, y: 0.5 })}>
              Pelota al centro
            </button>
            <button className="btn btn-danger" disabled={!state.board.drawings.length} onClick={() => void room.send('drawing:clear')}>
              Borrar todos los dibujos
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
