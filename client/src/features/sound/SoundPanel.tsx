import { useState } from 'react';
import type { SoundEffect } from '@shared/index';
import type { RoomApi } from '../../hooks/useRoom';
import { useToast } from '../../hooks/useToasts';

/** Solo se monta para el DM; el servidor también rechaza a los jugadores. No toca el marcador. */
export function SoundPanel({ room }: { room: RoomApi }) {
  const toast = useToast();
  const [busy, setBusy] = useState<SoundEffect | null>(null);
  const play = (effect: SoundEffect) => {
    setBusy(effect);
    void room.send('sound:play', { effect }).then((r) => {
      setBusy(null);
      if (!r.ok) toast(r.error, 'error');
    });
  };
  return (
    <section className="sound-panel" aria-label="Efectos de sonido">
      <small>Efectos de sonido</small>
      <div>
        <button className="btn btn-sm sfx" disabled={busy === 'whistle'} onClick={() => play('whistle')} title="Todos escuchan el silbato">
          <WhistleIcon /> Silbato
        </button>
        <button className="btn btn-sm sfx" disabled={busy === 'goal'} onClick={() => play('goal')} title="Solo el sonido: no registra el gol">
          <GoalIcon /> Sonido de gol
        </button>
      </div>
    </section>
  );
}

function WhistleIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="currentColor">
      <path d="M9 7h12v4h-6.2A6 6 0 1 1 9 7zm0 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM15 4h3v2h-3z" />
    </svg>
  );
}

function GoalIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M2 19V6h20v13" />
      <path d="M6 6v13M10 6v13M14 6v13M18 6v13M2 10h20M2 14h20" strokeWidth="0.8" />
      <circle cx="12" cy="17" r="2.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
