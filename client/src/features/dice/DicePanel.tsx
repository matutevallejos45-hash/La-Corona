import { useState } from 'react';
import { DICE_SIDES, parseFormula, type CharacterView, type DiceRollView } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { CharacterRollForm } from './CharacterRollForm';
import { RollCard } from '../history/RollCard';

/** Panel de dados. Los resultados siempre los genera el servidor. */
export function DicePanel({ room, myCharacters }: { room: RoomApi; myCharacters: CharacterView[] }) {
  const toast = useToast();
  const [mode, setMode] = useState<'manual' | 'character'>('manual');
  const [sides, setSides] = useState(20);
  const [count, setCount] = useState(1);
  const [mod, setMod] = useState(0);
  const [extra, setExtra] = useState(0);
  const [formula, setFormula] = useState('');
  const [action, setAction] = useState('');
  const [last, setLast] = useState<DiceRollView | null>(null);
  const [busy, setBusy] = useState(false);

  const built = `${count}d${sides}${mod ? (mod > 0 ? `+${mod}` : mod) : ''}`;
  const text = formula.trim() || built;
  const parsed = parseFormula(text);

  async function roll(f = text) {
    setBusy(true);
    const r = await room.send('dice:manual', { formula: f, extraBonus: formula.trim() ? 0 : extra, action });
    setBusy(false);
    if (!r.ok) return toast(r.error, 'error');
    setLast(r.data as DiceRollView);
  }

  return (
    <div className="dice-panel">
      <div className="seg">
        <button className={mode === 'manual' ? 'on' : ''} onClick={() => setMode('manual')}>
          Tirada manual
        </button>
        <button className={mode === 'character' ? 'on' : ''} onClick={() => setMode('character')}>
          Tirada de personaje
        </button>
      </div>
      {mode === 'manual' ? (
        <>
          <div className="dice-grid">
            {DICE_SIDES.map((d) => (
              <button key={d} className={`die ${sides === d ? 'on' : ''}`} onClick={() => (setSides(d), setFormula(''))} title={`D${d}`}>
                <span>D{d}</span>
              </button>
            ))}
          </div>
          <div className="grid3">
            <label className="field">
              <span>Cantidad</span>
              <input type="number" min={1} max={50} value={count} onChange={(e) => (setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1))), setFormula(''))} />
            </label>
            <label className="field">
              <span>Modificador</span>
              <input type="number" min={-999} max={999} value={mod} onChange={(e) => (setMod(Math.trunc(Number(e.target.value) || 0)), setFormula(''))} />
            </label>
            <label className="field">
              <span>Bonif. extra</span>
              <input type="number" min={-999} max={999} value={extra} onChange={(e) => setExtra(Math.trunc(Number(e.target.value) || 0))} />
            </label>
          </div>
          <label className="field">
            <span>O escribe una fórmula</span>
            <input value={formula} onChange={(e) => setFormula(e.target.value)} placeholder="Ej.: 2d6+3 · 3d10-2 · 1d20+1d4" maxLength={80} />
          </label>
          <label className="field">
            <span>Acción (opcional)</span>
            <input value={action} onChange={(e) => setAction(e.target.value)} maxLength={80} placeholder="Ej.: Disputa aérea" />
          </label>
          <div className={`formula-preview ${parsed.ok ? '' : 'bad'}`}>
            {parsed.ok ? (
              <span>
                {parsed.formula.normalized}
                {!formula.trim() && extra ? ` ${extra > 0 ? '+' : ''}${extra} bonif.` : ''}
              </span>
            ) : (
              <span>{parsed.error}</span>
            )}
          </div>
          <button className="btn btn-gold btn-block" disabled={busy || !parsed.ok} onClick={() => void roll()}>
            Lanzar {parsed.ok ? parsed.formula.normalized : ''}
          </button>
        </>
      ) : (
        <CharacterRollForm room={room} characters={myCharacters} onRolled={setLast} />
      )}
      {last && (
        <div className="last-roll">
          <small className="muted">Tu última tirada</small>
          <RollCard r={last} highlight />
        </div>
      )}
    </div>
  );
}
