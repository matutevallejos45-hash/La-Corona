import type { SoundEffect } from '@shared/index';

/**
 * Reproduce los efectos del DM en este navegador.
 * Archivos: /audio/whistle.mp3 y /audio/goal.mp3. Si faltan, un tono de prueba sintetizado (Web Audio).
 * Los navegadores bloquean el audio hasta que el usuario interactúa: `unlocked` lo indica.
 */
const SRC: Record<SoundEffect, string> = { whistle: '/audio/whistle.mp3', goal: '/audio/goal.mp3' };
const missing = new Set<SoundEffect>();
let ctx: AudioContext | null = null;
let unlocked = false;
const listeners = new Set<(u: boolean) => void>();

function setUnlocked(v: boolean) {
  if (unlocked === v) return;
  unlocked = v;
  listeners.forEach((fn) => fn(v));
}

export const audioState = {
  get unlocked() {
    return unlocked;
  },
  subscribe(fn: (u: boolean) => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
};

function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

/** Llamar desde un clic: habilita el audio para el resto de la sesión. */
export async function unlockAudio() {
  const c = audioCtx();
  try {
    await c?.resume();
    // Un audio silencioso "desbloquea" también los elementos <audio> en Safari (sin esperarlo: puede no resolverse nunca).
    const a = new Audio();
    a.muted = true;
    void a.play()?.catch(() => undefined);
  } catch {
    /* sin audio en este navegador */
  }
  setUnlocked(c ? c.state === 'running' : true);
}

/** Tono de prueba (solo si falta el archivo). */
function synth(effect: SoundEffect) {
  const c = audioCtx();
  if (!c || c.state !== 'running') return false;
  const t = c.currentTime;
  const out = c.createGain();
  out.connect(c.destination);
  if (effect === 'whistle') {
    // Silbato: tono agudo con trino.
    const o = c.createOscillator();
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    o.type = 'sine';
    o.frequency.value = 2800;
    lfo.frequency.value = 28;
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(o.frequency);
    o.connect(out);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.25, t + 0.03);
    out.gain.setValueAtTime(0.25, t + 0.75);
    out.gain.linearRampToValueAtTime(0, t + 0.9);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.95);
    lfo.stop(t + 0.95);
  } else {
    // Gol: golpe grave (pelota) + ruido que se apaga (red).
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.25);
    const g = c.createGain();
    g.gain.setValueAtTime(0.6, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.32);
    const len = Math.floor(c.sampleRate * 0.9);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const n = c.createBufferSource();
    n.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    const ng = c.createGain();
    ng.gain.value = 0.18;
    n.connect(f).connect(ng).connect(out);
    n.start(t + 0.05);
  }
  return true;
}

/** Devuelve false si el navegador bloqueó el audio. */
export async function playEffect(effect: SoundEffect): Promise<boolean> {
  if (missing.has(effect)) {
    const ok = synth(effect);
    if (!ok) setUnlocked(false);
    return ok;
  }
  const a = new Audio(SRC[effect]);
  a.preload = 'auto';
  try {
    await a.play();
    setUnlocked(true);
    return true;
  } catch (e) {
    const err = e as DOMException;
    if (err?.name === 'NotAllowedError') {
      setUnlocked(false);
      return false;
    }
    // El archivo no existe o no se puede decodificar: usar el tono de prueba desde ahora.
    missing.add(effect);
    const ok = synth(effect);
    if (!ok) setUnlocked(false);
    return ok;
  }
}
