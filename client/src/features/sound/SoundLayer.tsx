import { useEffect, useState } from 'react';
import type { RoomApi } from '../../hooks/useRoom';
import { audioState, playEffect, unlockAudio } from './soundPlayer';

const played = new Set<string>();

/** Escucha los efectos del DM (en vivo, una vez por id) y ofrece activar el sonido si el navegador lo bloquea. */
export function SoundLayer({ room }: { room: RoomApi }) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    // Cualquier primer clic o tecla habilita el audio sin pedir nada.
    const first = () => void unlockAudio();
    window.addEventListener('pointerdown', first, { once: true });
    window.addEventListener('keydown', first, { once: true });
    const off = audioState.subscribe((u) => u && setBlocked(false));
    return () => {
      window.removeEventListener('pointerdown', first);
      window.removeEventListener('keydown', first);
      off();
    };
  }, []);

  useEffect(
    () =>
      room.onSound(({ id, effect }) => {
        if (played.has(id)) return;
        played.add(id);
        void playEffect(effect).then((ok) => !ok && setBlocked(true));
      }),
    [room.onSound],
  );

  if (!blocked) return null;
  return (
    <button className="btn btn-sm btn-gold sound-unlock" onClick={() => void unlockAudio().then(() => setBlocked(!audioState.unlocked))}>
      🔊 Activar sonido
    </button>
  );
}
