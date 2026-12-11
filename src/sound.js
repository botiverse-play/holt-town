// Sound. The game's only sound so far is thunder: the engine's synthesizer renders it once (renderVoices in
// @holtjs/stage/audio gives samples, not playback), and Web Audio plays it. Browsers only let a page make
// sound after the player has pressed or clicked something, so nothing is set up before that.
import { renderVoices } from '@holtjs/stage/audio';

const RATE = 44100;

/**
 * Thunder as synthesizer voices: a crack, a roll of low noise that slides lower as it dies away, a second
 * roll behind it, and a sine under both. Any `w` the synthesizer does not know is noise, whose pitch `f` is
 * how often it draws a new value.
 */
export function thunderVoices() {
  return [
    { w: 'noise', t: 0, f: 5200, f1: 900, a: 0.002, h: 0.05, d: 0.4, vol: 0.8, lp: 2600, lp1: 300, seed: 11 },
    { w: 'noise', t: 0.04, f: 950, f1: 110, a: 0.02, h: 0.3, d: 3.1, vol: 0.95, lp: 620, lp1: 70, punch: 0.4, seed: 23 },
    { w: 'noise', t: 0.75, f: 520, f1: 90, a: 0.25, h: 0.35, d: 2.6, vol: 0.6, lp: 320, lp1: 60, seed: 37 },
    { w: 'sin', t: 0.02, f: 58, f1: 36, a: 0.05, h: 0.5, d: 2.4, vol: 0.4, vib: [0.6, 5] },
  ];
}

export function createSound() {
  const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  let ctx = null;
  let thunderBuffer = null;

  function unlock(e) {
    if (!e.isTrusted || !Ctx) return; // scripted key presses (the boot check) do not count as the player
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
    try {
      ctx = new Ctx();
      const samples = renderVoices(thunderVoices(), RATE);
      thunderBuffer = ctx.createBuffer(1, samples.length, RATE);
      thunderBuffer.getChannelData(0).set(samples);
    } catch {
      ctx = null;
    }
  }
  if (Ctx) {
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  return {
    /** `near` 0 (far: quiet, low and dull) .. 1 (overhead). Silent until the player has touched the page. */
    thunder(near = 1) {
      if (!ctx || !thunderBuffer || ctx.state !== 'running') return false;
      const source = ctx.createBufferSource();
      source.buffer = thunderBuffer;
      source.playbackRate.value = 0.72 + 0.33 * near;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500 + 5500 * near * near;
      const gain = ctx.createGain();
      gain.gain.value = 0.25 + 0.65 * near;
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start();
      return true;
    },
  };
}
