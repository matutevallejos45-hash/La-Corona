import { useEffect, useRef, useState } from 'react';
import type { DiceRollView } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';

/**
 * Animación a pantalla completa para Nat 1 / Nat 20 (dado natural de un d20, calculado en el servidor).
 * Videos: client/public/animations/nat1.mp4 y nat20.mp4. Si faltan, se muestra una animación CSS.
 * Se reproduce una sola vez por tirada (id), solo para tiradas que llegan en vivo: nunca al reconectar.
 */
const SRC = { nat1: '/animations/nat1.mp4', nat20: '/animations/nat20.mp4' } as const;
const MAX_MS = 12000; // tope de seguridad si el video no termina
const PLACEHOLDER_MS = 2800;
const played = new Set<string>();

export function CritOverlay({ room }: { room: RoomApi }) {
  const [crit, setCrit] = useState<DiceRollView | null>(null);
  const queue = useRef<DiceRollView[]>([]);

  useEffect(
    () =>
      room.onRoll((r) => {
        if (!r.critical || played.has(r.id)) return;
        played.add(r.id);
        setCrit((cur) => {
          if (cur) {
            queue.current.push(r);
            return cur;
          }
          return r;
        });
      }),
    [room.onRoll],
  );

  const close = () => setCrit(queue.current.shift() ?? null);
  if (!crit) return null;
  return <CritPlayer key={crit.id} r={crit} onDone={close} />;
}

function CritPlayer({ r, onDone }: { r: DiceRollView; onDone: () => void }) {
  const kind = r.critical!;
  const video = useRef<HTMLVideoElement>(null);
  const [missing, setMissing] = useState(false);
  const [muted, setMuted] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const t = setTimeout(() => done.current(), missing ? PLACEHOLDER_MS : MAX_MS);
    return () => clearTimeout(t);
  }, [missing]);

  useEffect(() => {
    const v = video.current;
    if (!v || missing) return;
    v.muted = false;
    v.play().catch(() => {
      // El navegador bloqueó el audio: reproducimos sin sonido y ofrecemos activarlo.
      v.muted = true;
      setMuted(true);
      v.play().catch(() => setMissing(true));
    });
  }, [missing]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && done.current();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  return (
    <div className={`crit-overlay ${kind}`} role="dialog" aria-label={kind === 'nat20' ? 'Natural 20' : 'Natural 1'} onClick={() => done.current()}>
      {!missing && <video ref={video} src={SRC[kind]} playsInline preload="auto" onEnded={() => done.current()} onError={() => setMissing(true)} />}
      {missing && (
        <div className="crit-placeholder">
          <b>{kind === 'nat20' ? '¡NAT 20!' : 'NAT 1'}</b>
        </div>
      )}
      <div className="crit-caption">
        {r.participantName}
        {r.characterName ? ` · ${r.characterName}` : ''}
      </div>
      {muted && !missing && (
        <button
          className="btn btn-sm crit-sound"
          onClick={(e) => {
            e.stopPropagation();
            if (video.current) video.current.muted = false;
            setMuted(false);
          }}
        >
          🔊 Activar sonido
        </button>
      )}
    </div>
  );
}
