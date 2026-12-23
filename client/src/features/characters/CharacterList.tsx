import { useEffect, useState } from 'react';
import { cardStatus, type CategoryView, type CharacterView, type RoomState } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';
import { assetUrl } from '../../services/config';

const NONE = '__none';

/** Secciones plegadas, por usuario y por sala (solo en este navegador). */
function useCollapsed(roomId: string, me: string) {
  const key = `lacorona:collapsed:${roomId}:${me}`;
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify([...set]));
    } catch {
      /* almacenamiento lleno o bloqueado: no es crítico */
    }
  }, [key, set]);
  const toggle = (id: string) =>
    setSet((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return [set, toggle] as const;
}

export function CharacterList({ state, room, onSelect, onImport, canImport }: { state: RoomState; room: RoomApi; onSelect: (id: string) => void; onImport: () => void; canImport: boolean }) {
  const toast = useToast();
  const isDM = state.me.role === 'DM';
  const names = new Map(state.participants.map((p) => [p.id, p.displayName]));
  const [collapsed, toggle] = useCollapsed(state.room.id, state.me.participantId);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const cats = state.categories;
  const known = new Set(cats.map((c) => c.id));
  const inCat = (id: string | null) => state.characters.filter((c) => (id === null ? !c.categoryId || !known.has(c.categoryId) : c.categoryId === id));
  const mine = state.characters.filter((c) => c.ownerParticipantId === state.me.participantId);
  const result = (r: { ok: boolean; error?: string }, msg?: string) => (r.ok ? msg && toast(msg) : toast(r.error ?? 'Error', 'error'));

  const move = (i: number, dir: -1 | 1) => {
    const order = cats.map((c) => c.id);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    void room.send('category:reorder', { order }).then((r) => result(r));
  };

  const row = (c: CharacterView) => {
    const onField = state.tokens.some((t) => t.characterId === c.id);
    const img = assetUrl(c.avatarUrl);
    const cs = cardStatus(state.sanctions, c.id);
    return (
      <li key={c.id} className="char-li">
        <button className="char-row" onClick={() => onSelect(c.id)}>
          <span className="avatar-sm">{img ? <img src={img} alt="" /> : `${c.name[0] ?? ''}${c.surname[0] ?? ''}`}</span>
          <span className="char-row-name">
            <b>
              {c.name} {c.surname}
              {cs.yellows > 0 && !cs.red && <i className="mini-card yellow" title="Amonestado" />}
              {cs.red && <i className="mini-card red" title="Expulsado" />}
            </b>
            <small className="muted">
              Nv. {c.level} · {names.get(c.ownerParticipantId ?? '') ?? 'sin jugador'}
              {c.ownerParticipantId === state.me.participantId ? ' (vos)' : ''}
            </small>
          </span>
          <span className={`pill ${onField ? 'pill-on' : ''}`}>{onField ? 'En campo' : 'Banco'}</span>
        </button>
        {isDM && (
          <select
            className="cat-select"
            aria-label={`Categoría de ${c.name}`}
            title="Mover a otra categoría"
            value={c.categoryId && known.has(c.categoryId) ? c.categoryId : NONE}
            onChange={(e) => void room.send('character:category', { characterId: c.id, categoryId: e.target.value === NONE ? null : e.target.value }).then((r) => result(r))}
          >
            <option value={NONE}>Sin categoría</option>
            {cats.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
        )}
      </li>
    );
  };

  const section = (cat: CategoryView | null, i: number) => {
    const id = cat?.id ?? NONE;
    const list = inCat(cat?.id ?? null);
    const open = !collapsed.has(id);
    if (!cat && list.length === 0 && cats.length > 0) return null;
    return (
      <section key={id} className={`cat-section ${open ? 'open' : ''}`}>
        <header className="cat-head">
          {renaming?.id === id ? (
            <form
              className="cat-rename"
              onSubmit={(e) => {
                e.preventDefault();
                void room.send('category:rename', { categoryId: id, name: renaming.name.trim() }).then((r) => {
                  result(r);
                  if (r.ok) setRenaming(null);
                });
              }}
            >
              <input value={renaming.name} maxLength={40} autoFocus onChange={(e) => setRenaming({ id, name: e.target.value })} />
              <button className="btn btn-sm" disabled={!renaming.name.trim()}>
                OK
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRenaming(null)}>
                ✕
              </button>
            </form>
          ) : (
            <button className="cat-toggle" aria-expanded={open} onClick={() => toggle(id)}>
              <span className="cat-caret">{open ? '▾' : '▸'}</span>
              <b>{cat?.name ?? 'Sin categoría'}</b>
              <small className="count">{list.length}</small>
            </button>
          )}
          {isDM && cat && renaming?.id !== id && (
            <span className="cat-tools">
              <button className="icon-btn sm" title="Subir" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button className="icon-btn sm" title="Bajar" disabled={i === cats.length - 1} onClick={() => move(i, 1)}>
                ↓
              </button>
              <button className="icon-btn sm" title="Renombrar" onClick={() => setRenaming({ id, name: cat.name })}>
                ✎
              </button>
              <button
                className="icon-btn sm"
                title="Eliminar categoría"
                onClick={() => {
                  if (confirm(`¿Eliminar la categoría «${cat.name}»? Sus fichas pasan a «Sin categoría». No se borra ningún personaje.`))
                    void room.send('category:delete', { categoryId: id }).then((r) => result(r, 'Categoría eliminada.'));
                }}
              >
                🗑
              </button>
            </span>
          )}
        </header>
        {open && (list.length ? <ul className="char-list">{list.map(row)}</ul> : <p className="muted small cat-empty">Sin personajes.</p>)}
      </section>
    );
  };

  return (
    <div className="stack">
      <button className="btn btn-gold btn-block" disabled={!canImport} onClick={onImport} title={canImport ? '' : 'El DM no habilitó la importación'}>
        Importar personaje (JSON)
      </button>
      {!canImport && <p className="muted small">El DM no habilitó la importación de personajes.</p>}
      {!isDM && (
        <>
          <h3 className="section-title">Mis personajes</h3>
          {mine.length === 0 && <p className="muted small">Todavía no importaste ningún personaje.</p>}
          <ul className="char-list">{mine.map(row)}</ul>
        </>
      )}
      <h3 className="section-title">Todos los personajes</h3>
      {state.characters.length === 0 && <p className="muted small">Nadie importó personajes todavía.</p>}
      {cats.map((c, i) => section(c, i))}
      {section(null, -1)}
      {isDM && (
        <form
          className="cat-new"
          onSubmit={(e) => {
            e.preventDefault();
            const name = newName.trim();
            if (!name) return;
            void room.send('category:create', { name }).then((r) => {
              result(r, `Categoría «${name}» creada.`);
              if (r.ok) setNewName('');
            });
          }}
        >
          <input value={newName} maxLength={40} placeholder="Nueva categoría (ej.: Equipo A, NPCs)" onChange={(e) => setNewName(e.target.value)} />
          <button className="btn btn-sm" disabled={!newName.trim()}>
            + Crear
          </button>
        </form>
      )}
    </div>
  );
}
