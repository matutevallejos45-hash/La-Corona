import { useState } from 'react';
import { MAX_IMPORT_BYTES, SKILLS_BY_ID, modifierFor, formatBonus, rankFor, parseCreatorJson, ATTRIBUTES, type CharacterView, type ImportResult } from '@shared/index';
import { Modal } from '../../components/Modal';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';

/**
 * Importar personaje: el jugador elige el JSON descargado del creador,
 * ve una vista previa y confirma. El servidor vuelve a validarlo todo.
 */
export function ImportDialog({ room, onClose, replace, onImported }: { room: RoomApi; onClose: () => void; replace?: CharacterView | null; onImported?: (c: CharacterView) => void }) {
  const toast = useToast();
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);

  async function pick(file: File | undefined) {
    if (!file) return;
    setFileName(file.name);
    if (file.size > MAX_IMPORT_BYTES) {
      setResult({ ok: false, errors: ['El archivo es demasiado grande (máx. 200 KB).'] });
      return;
    }
    const t = await file.text();
    setText(t);
    setResult(parseCreatorJson(t));
  }

  async function confirm() {
    if (!text || !result?.ok) return;
    if (replace && !confirmReplace) return setConfirmReplace(true);
    setBusy(true);
    const r = await room.send('character:import', { json: text, replaceCharacterId: replace?.id ?? null });
    setBusy(false);
    if (!r.ok) return toast(r.error, 'error');
    toast(replace ? 'Personaje actualizado.' : 'Personaje importado.', 'ok');
    onImported?.(r.data as CharacterView);
    onClose();
  }

  const c = result?.ok ? result.character : null;
  return (
    <Modal title={replace ? `Actualizar a ${replace.name} ${replace.surname}` : 'Importar personaje'} onClose={onClose} wide>
      <p className="muted">
        Elige el archivo <b>.json</b> que descargaste desde el creador de fichas Blue Lock 5e (botón «Descargar JSON»).
      </p>
      <label className="file-drop">
        <input type="file" accept="application/json,.json" onChange={(e) => void pick(e.target.files?.[0])} />
        <span>{fileName || 'Seleccionar archivo JSON…'}</span>
      </label>
      {result && !result.ok && (
        <div className="error-box">
          <b>No se puede importar este archivo:</b>
          <ul>
            {result.errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {c && (
        <div className="import-preview">
          <div className="preview-head">
            <div>
              <p className="eyebrow">Vista previa</p>
              <h3 className="big-name">
                {c.name} <span className="gold">{c.surname}</span>
              </h3>
              <p className="muted">
                {c.age !== null ? `${c.age} años · ` : ''}Nivel {c.level} · EGO {c.ego}
              </p>
            </div>
          </div>
          <div className="mini-stats">
            {ATTRIBUTES.map((a) => (
              <div key={a} className="mini-stat">
                <small>{a}</small>
                <b>{c.stats[a]}</b>
                <span>
                  {rankFor(c.stats[a])} · {formatBonus(modifierFor(c.stats[a]))}
                </span>
              </div>
            ))}
          </div>
          <p>
            <small className="muted">Skills: </small>
            {c.skills.length ? c.skills.map((s) => SKILLS_BY_ID.get(s)?.name).join(', ') : 'ninguna'}
          </p>
          {c.weapon && (
            <p>
              <small className="muted">Arma: </small>
              {c.weapon}
            </p>
          )}
          {result?.ok && result.warnings.map((w, i) => <p key={i} className="warn small">{w}</p>)}
          {replace && (
            <p className="warn small">
              Se reemplazarán los datos de <b>{replace.name} {replace.surname}</b>. Su ficha en el campo, su dueño y su imagen se conservan.
            </p>
          )}
        </div>
      )}
      <div className="row end">
        <button className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn btn-gold" disabled={!c || busy} onClick={() => void confirm()}>
          {replace ? (confirmReplace ? 'Sí, reemplazar datos' : 'Actualizar personaje') : 'Confirmar importación'}
        </button>
      </div>
    </Modal>
  );
}
