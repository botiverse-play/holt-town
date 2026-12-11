// Sound. The game's only sound so far is thunder: synthesizer voices the engine renders once and plays.
// Browsers only let a page make sound after the player has pressed or clicked something; the engine's audio
// output waits for that by itself, and a sound asked for before it is simply not played.
import { createAudioOutput } from '@holtjs/stage/audio-output';

/**
 * Thunder as synthesizer voices: a crack, a roll of low noise that slides lower as it dies away, a second
 * roll behind it, and a sine under both. Any `w` the synthesizer does not know is noise, whose pitch `f` is
 * how often it draws a new value.
 */
const THUNDER = [
  { w: 'noise', t: 0, f: 5200, f1: 900, a: 0.002, h: 0.05, d: 0.4, vol: 0.8, lp: 2600, lp1: 300, seed: 11 },
  { w: 'noise', t: 0.04, f: 950, f1: 110, a: 0.02, h: 0.3, d: 3.1, vol: 0.95, lp: 620, lp1: 70, punch: 0.4, seed: 23 },
  { w: 'noise', t: 0.75, f: 520, f1: 90, a: 0.25, h: 0.35, d: 2.6, vol: 0.6, lp: 320, lp1: 60, seed: 37 },
  { w: 'sin', t: 0.02, f: 58, f1: 36, a: 0.05, h: 0.5, d: 2.4, vol: 0.4, vib: [0.6, 5] },
];

/** The voices of the thunder (one list, so the engine renders it once and keeps it). */
export function thunderVoices() {
  return THUNDER;
}

export function createSound() {
  const audio = createAudioOutput();
  return {
    /** The engine's audio output (state, volume settings, the node to tap for a check). */
    audio,
    /** `near` 0 (far: quiet, low and dull) .. 1 (overhead). Silent until the player has touched the page. */
    thunder(near = 1) {
      if (audio.state !== 'running') return false;
      audio.play(THUNDER, { volume: 0.25 + 0.65 * near, rate: 0.72 + 0.33 * near, lowPassHz: 500 + 5500 * near * near });
      return true;
    },
  };
}
