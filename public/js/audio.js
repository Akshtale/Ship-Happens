import { store } from './util.js';

let ctx = null;
let muted = store.get('sh_muted') === '1';

export const isMuted = () => muted;
export function setMuted(v) { muted = v; store.set('sh_muted', v ? '1' : '0'); }

/** Short synthesized tones: no audio files, and silent until the user has interacted. */
export function beep(freq = 440, dur = 0.1, type = 'square', vol = 0.03) {
  if (muted) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + dur);
  } catch { /* audio is optional */ }
}

export const jingle = (win) => (win ? [523, 659, 784, 1047] : [220, 196, 165])
  .forEach((f, i) => setTimeout(() => beep(f, 0.22, 'triangle', 0.05), i * 150));
export const alarm = () => { beep(330, 0.14, 'sawtooth', 0.04); setTimeout(() => beep(247, 0.14, 'sawtooth', 0.04), 170); };
