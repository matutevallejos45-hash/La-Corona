import { useEffect, useMemo, useRef, useState } from 'react';
import type { CharacterView, RoomState } from '@shared/index';
import { Brand } from '../../components/Brand';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { prefs } from '../../services/sessions';
import { navigate } from '../../services/router';
import { ConnectionBadge } from '../rooms/ConnectionBadge';
import { FieldPanel, GamePanel, ParticipantsPanel, PermissionsPanel } from '../rooms/DMPanels';
import { CharacterList } from '../characters/CharacterList';
import { CharacterPanel } from '../characters/CharacterPanel';
import { ImportDialog } from '../characters/ImportDialog';
import { DicePanel } from '../dice/DicePanel';
import { HistoryPanel } from '../history/HistoryPanel';
import { CardOverlay } from '../cards/CardOverlay';
import { CritOverlay } from '../dice/CritOverlay';
import { SoundLayer } from '../sound/SoundLayer';
import { SoundPanel } from '../sound/SoundPanel';
import { RollOverlay } from '../dice/RollOverlay';
import { Scoreboard } from '../score/Scoreboard';
import { ScorePanel } from '../score/ScorePanel';
import { ToolsPanel } from '../tools/ToolsPanel';
import { BALL_KEY, Field, type Camera, type FieldHandle } from './Field';
import { TOOL_ICONS, TOOL_LABELS, type Tool, type ToolOptions } from './tools';

type Tab = 'character' | 'characters' | 'dice' | 'history' | 'score' | 'tools' | 'people' | 'field' | 'permissions' | 'game';

const TAB_LABELS: Record<Tab, string> = {
  character: 'Ficha',
  characters: 'Personajes',
  dice: 'Dados',
  history: 'Historial',
  score: 'Marcador',
  tools: 'Herramientas',
  people: 'Participantes',
  field: 'Campo',
  permissions: 'Permisos',
  game: 'Partida',
};

const SAVE_LABEL = { saving: 'Guardando…', saved: 'Guardado', error: 'Error de guardado' };

export function BoardScreen({ room, state, adminKey, onLeave }: { room: RoomApi; state: RoomState; adminKey?: string; onLeave: () => void }) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const perms = state.room.settings.permissions;
  const [tool, setTool] = useState<Tool>('select');
  const [options, setOptions] = useState<ToolOptions>({ color: '#ffcc00', width: 0.4, markerKind: 'posicion', markerLabel: '' });
  const [selected, setSelected] = useState<string | null>(null);
  /** Selección conjunta temporal (fichas propias + pelota). No se guarda. */
  const [group, setGroup] = useState<string[]>([]);
  const [multi, setMulti] = useState(false);
  const [tab, setTab] = useState<Tab>('characters');
  const [sidebar, setSidebar] = useState(prefs.get().sidebarOpen);
  const [showNames, setShowNames] = useState(prefs.get().showNames);
  const [placing, setPlacing] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [cam, setCam] = useState<Camera>({ x: 0, y: 0, k: 1 });
  const fieldRef = useRef<FieldHandle>(null);

  useEffect(() => {
    prefs.set({ sidebarOpen: sidebar, showNames });
  }, [sidebar, showNames]);

  // Esc vuelve al modo seleccionar.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (e.key === 'Escape') {
        setTool('select');
        setPlacing(null);
        setGroup([]);
        setMulti(false);
      }
      if (e.key === '+' || e.key === '=') fieldRef.current?.zoom(1.2);
      if (e.key === '-') fieldRef.current?.zoom(1 / 1.2);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const selectedChar = state.characters.find((c) => c.id === selected) ?? null;
  useEffect(() => {
    if (selected && !selectedChar) setSelected(null);
  }, [selected, selectedChar]);

  // Quitar de la selección conjunta lo que ya no existe o ya no se puede mover.
  useEffect(() => {
    setGroup((g) => {
      const next = g.filter((k) => {
        if (k === BALL_KEY) return state.board.ball.visible && (isDM || perms.moveBall);
        const t = state.tokens.find((x) => x.id === k);
        return !!t && canMoveToken(state.characters.find((c) => c.id === t.characterId));
      });
      return next.length === g.length ? g : next;
    });
  }, [state.tokens, state.characters, state.board.ball.visible, perms.moveBall, perms.moveTokens]); // eslint-disable-line react-hooks/exhaustive-deps

  const myCharacters = useMemo(() => (isDM ? state.characters : state.characters.filter((c) => c.ownerParticipantId === state.me.participantId)), [isDM, state.characters, state.me.participantId]);
  const owns = (c: CharacterView | undefined) => !!c && c.ownerParticipantId === state.me.participantId;
  const canMoveToken = (c: CharacterView | undefined) => isDM || (perms.moveTokens && owns(c));
  const canPlace = (c: CharacterView | undefined) => isDM || (perms.placeTokens && owns(c));
  const canDraw = isDM || perms.drawing;
  const canMarkers = isDM || perms.editMarkers;
  const connected = state.participants.filter((p) => p.connected).length;

  function select(id: string | null) {
    setSelected(id);
    if (!id) setGroup([]);
    if (id) {
      setTab('character');
      setSidebar(true);
    }
  }

  const tabs: Tab[] = ['character', 'characters', 'dice', 'history', 'score', 'tools', 'people', ...(isDM ? (['field', 'permissions', 'game'] as Tab[]) : [])];
  const tools: Tool[] = ['select', 'pan', 'marker', 'line', 'arrow', 'path', 'area', 'erase'];
  const toolEnabled = (t: Tool) => (t === 'marker' ? canMarkers : ['line', 'arrow', 'path', 'area'].includes(t) ? canDraw : t === 'erase' ? canDraw || canMarkers : true);

  return (
    <div className={`board-screen ${sidebar ? 'with-sidebar' : ''}`}>
      <header className="topbar">
        <button className="link-btn" onClick={() => navigate('/')} title="Inicio">
          <Brand small />
        </button>
        <div className="top-room">
          <b>{state.room.name}</b>
          <small className="muted">
            {state.room.status === 'LOCKED' ? 'Entrada bloqueada · ' : state.room.status === 'CLOSED' ? 'Cerrada · ' : ''}
            {connected}/{state.participants.length} conectados
          </small>
        </div>
        <div className="top-right">
          {room.save && <span className={`save save-${room.save.status}`} title={room.save.message}>{SAVE_LABEL[room.save.status]}</span>}
          <ConnectionBadge connection={room.connection} />
          <span className="me">
            {state.me.displayName} <em className={`tag ${isDM ? '' : 'tag-blue'}`}>{isDM ? 'DM' : 'Jugador'}</em>
          </span>
          <button className="btn btn-ghost btn-sm" onClick={onLeave}>
            Sala de espera
          </button>
          {isDM && (
            <button className="icon-btn" title="Configuración" onClick={() => (setTab('game'), setSidebar(true))}>
              ⚙
            </button>
          )}
          <button className="btn btn-sm" onClick={() => setSidebar((v) => !v)} aria-expanded={sidebar}>
            {sidebar ? 'Cerrar panel' : 'Abrir panel'}
          </button>
        </div>
      </header>

      <main className="board-main">
        <div className="field-wrap">
          <Field
            state={state}
            room={room}
            tool={tool}
            options={options}
            selectedCharacterId={selected}
            onSelect={select}
            placing={placing}
            onPlaced={() => setPlacing(null)}
            canMoveToken={canMoveToken}
            canMoveBall={isDM || perms.moveBall}
            canTraces={isDM || perms.traces}
            group={group}
            onGroup={setGroup}
            multi={multi}
            canMarkers={canMarkers}
            canDraw={canDraw}
            isDM={isDM}
            showNames={showNames}
            handleRef={fieldRef}
            onCamera={setCam}
          />
          <Scoreboard sb={state.scoreboard} onOpen={() => (setTab('score'), setSidebar(true))} />
          <RollOverlay room={room} />
          {isDM && <SoundPanel room={room} />}
          <div className={`group-bar ${group.length ? 'active' : ''}`}>
            <button className={`btn btn-sm ${multi ? 'btn-gold' : ''}`} onClick={() => setMulti((v) => !v)} aria-pressed={multi} title="También: Shift + clic sobre fichas o la pelota">
              {multi ? 'Selección múltiple: activa' : 'Selección múltiple'}
            </button>
            {group.length > 0 && (
              <>
                <span>
                  {group.filter((k) => k !== BALL_KEY).length} ficha(s){group.includes(BALL_KEY) ? ' + pelota' : ''} · arrastrá cualquiera para mover todo
                </span>
                <button className="btn btn-sm btn-ghost" onClick={() => setGroup([])}>
                  Deseleccionar
                </button>
              </>
            )}
            {group.length === 0 && <small className="muted">Shift + clic en tu ficha y la pelota para moverlas juntas · clic derecho y arrastrar: trazo de 4 s</small>}
          </div>
          <nav className="toolbar" aria-label="Herramientas del campo">
            {tools.map((t) => (
              <button
                key={t}
                className={`tool ${tool === t ? 'on' : ''}`}
                disabled={!toolEnabled(t)}
                title={TOOL_LABELS[t] + (toolEnabled(t) ? '' : ' (deshabilitado por el DM)')}
                aria-label={TOOL_LABELS[t]}
                onClick={() => {
                  setTool(t);
                  if (t === 'marker' || t === 'line' || t === 'arrow' || t === 'path' || t === 'area') {
                    setTab('tools');
                  }
                }}
              >
                {TOOL_ICONS[t]}
              </button>
            ))}
          </nav>
          <div className="view-controls">
            <button className="icon-btn" title="Acercar" onClick={() => fieldRef.current?.zoom(1.25)}>
              ＋
            </button>
            <span className="zoom-label">{Math.round(cam.k * 100)}%</span>
            <button className="icon-btn" title="Alejar" onClick={() => fieldRef.current?.zoom(1 / 1.25)}>
              －
            </button>
            <button className="btn btn-sm" onClick={() => fieldRef.current?.fit()}>
              Ajustar
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => fieldRef.current?.reset()}>
              Restablecer vista
            </button>
            <label className="mini-check">
              <input type="checkbox" checked={showNames} onChange={(e) => setShowNames(e.target.checked)} /> Nombres
            </label>
          </div>
          {placing && (
            <div className="placing-hint">
              Haz clic en el campo para colocar a <b>{state.characters.find((c) => c.id === placing)?.name}</b>.{' '}
              <button className="link-btn gold" onClick={() => setPlacing(null)}>
                Cancelar
              </button>
            </div>
          )}
          {room.connection !== 'connected' && <div className="offline-banner">Sin conexión con el servidor. Reintentando… Tus cambios no se envían hasta reconectar.</div>}
        </div>

        {sidebar && (
          <aside className="sidebar">
            <nav className="tabs" role="tablist">
              {tabs.map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
                  {TAB_LABELS[t]}
                  {t === 'history' && state.rolls.length > 0 && <small className="count">{state.rolls.length}</small>}
                </button>
              ))}
            </nav>
            <div className="tab-body">
              {tab === 'character' &&
                (selectedChar ? (
                  <CharacterPanel
                    key={selectedChar.id}
                    c={selectedChar}
                    state={state}
                    room={room}
                    canPlace={canPlace(selectedChar)}
                    canMove={canMoveToken(selectedChar)}
                    onPlace={() => {
                      setPlacing(selectedChar.id);
                      setTool('select');
                      toast('Haz clic en el campo para colocar la ficha.');
                    }}
                    onClose={() => setSelected(null)}
                  />
                ) : (
                  <p className="muted">Selecciona una ficha del campo o un personaje de la lista para ver sus datos.</p>
                ))}
              {tab === 'characters' && <CharacterList state={state} room={room} onSelect={select} onImport={() => setImporting(true)} canImport={isDM || perms.importCharacters} />}
              {tab === 'dice' && <DicePanel room={room} myCharacters={myCharacters} />}
              {tab === 'history' && <HistoryPanel rolls={state.rolls} room={room} isDM={isDM} />}
              {tab === 'score' && <ScorePanel state={state} room={room} />}
              {tab === 'tools' && <ToolsPanel state={state} room={room} tool={tool} options={options} setOptions={setOptions} canMarkers={canMarkers} canDraw={canDraw} />}
              {tab === 'people' && <ParticipantsPanel state={state} room={room} />}
              {tab === 'field' && isDM && <FieldPanel state={state} room={room} />}
              {tab === 'permissions' && isDM && <PermissionsPanel state={state} room={room} />}
              {tab === 'game' && isDM && <GamePanel state={state} room={room} adminKey={adminKey} />}
            </div>
          </aside>
        )}
      </main>
      <CritOverlay room={room} />
      <CardOverlay room={room} />
      <SoundLayer room={room} />
      {importing && <ImportDialog room={room} onClose={() => setImporting(false)} onImported={(c) => select(c.id)} />}
    </div>
  );
}
