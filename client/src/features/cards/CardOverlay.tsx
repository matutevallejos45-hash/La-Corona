import { useEffect, useRef, useState } from 'react';
import type { CardAnnounce } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';

/**
 * Anuncio de tarjeta a pantalla completa para todos. Una vez por id, solo en vivo.
 * Videos opcionales: client/public/animations/amarilla.mp4 y roja.mp4. Si faltan, animación CSS.
 */
const SRC = { YELLOW: '/animations/amarilla.mp4', RED: '/animations/roja.mp4' } as const;
const CSS_MS = 3600;
const MAX_MS = 10000;
const played = new Set<string>();

export function CardOverlay({ room }: { room: RoomApi }) {
  const [cur, setCur] = useState<CardAnnounce | null>(null);
  const queue = useRef<CardAnnounce[]>([]);
  useEffect(
    () =>
      room.onCard((a) => {
        if (played.has(a.id)) return;
        played.add(a.id);
        setCur((c) => {
          if (c) {
            queue.current.push(a);
            return c;
          }
          return a;
        });
      }),
    [room.onCard],
  );
  if (!cur) return null;
  return <CardShow key={cur.id} a={cur} onDone={() => setCur(queue.current.shift() ?? null)} />;
}

function CardShow({ a, onDone }: { a: CardAnnounce; onDone: () => void }) {
  const [video, setVideo] = useState(true);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current(), video ? MAX_MS : CSS_MS);
    return () => clearTimeout(t);
  }, [video]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && done.current();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const red = a.kind === 'RED';
  const title = a.cause === 'SECOND_YELLOW' ? 'Expulsado por doble amarilla' : red ? 'Tarjeta roja · Expulsión' : 'Tarjeta amarilla';
  return (
    <div className={`card-overlay ${red ? 'red' : 'yellow'} ${a.cause === 'SECOND_YELLOW' ? 'second' : ''}`} role="alertdialog" aria-label={title} onClick={() => done.current()}>
      {video && (
        <video
          src={SRC[a.kind]}
          autoPlay
          muted
          playsInline
          onEnded={() => done.current()}
          onError={() => setVideo(false)}
          // Un archivo que no es video (p. ej. la página de la app) también cae acá.
          onLoadedMetadata={(e) => e.currentTarget.videoWidth === 0 && setVideo(false)}
        />
      )}
      {!video && (
        <div className="co-stage">
          <div className="co-rays" />
          <div className="co-cards">
            {a.cause === 'SECOND_YELLOW' && <div className="co-card yellow ghost" />}
            <div className={`co-card ${red ? 'red' : 'yellow'}`} />
          </div>
        </div>
      )}
      <div className="co-text">
        <div className="co-title">{title}</div>
        <div className="co-name">{a.characterName}</div>
        <div className="co-owner">Jugador: {a.ownerName}</div>
        {a.reason && <div className="co-reason">«{a.reason}»</div>}
      </div>
    </div>
  );
}
