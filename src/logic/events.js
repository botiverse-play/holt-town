// Random events: short happenings on top of the weather. A thunderstorm in the rain (lightning, then thunder),
// a gust of wind, a shooting star on a clear night, a rainbow when rain ends under a low sun. Pure logic, on its
// own seeded source; src/sky.js shows them and src/sound.js makes the thunder.
import { createRng, rand, randBetween, sunDirection } from './weather.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** The line said when each event starts. */
export const EVENT_LABELS = { storm: '雷阵雨来了', gust: '起风了', star: '看，流星', rainbow: '雨停了，出彩虹了' };

/**
 * The numbers the events run on. Rates are starts per second while the event's condition holds.
 *   storm    a spell of lightning in settled rain; strikes come `gap` seconds apart, thunder follows each by
 *            `thunderDelay` seconds (the nearer the strike, the sooner and louder)
 *   gust     the wind number rises by `peak` for `seconds`; windier weather gusts more often
 *   star     a streak lasting `seconds`, only in the dark under an open sky
 *   rainbow  when rain ends with the sun up but not high, with this `chance`
 */
export const EVENTS = {
  storm: { rate: 1 / 40, seconds: [18, 35], firstStrike: [1, 3], gap: [2.5, 8], thunderDelay: [0.4, 3.2], flashSeconds: 0.7 },
  gust: { rate: 1 / 140, seconds: [5, 9], peak: [0.45, 0.8] },
  star: { rate: 1 / 25, seconds: [0.8, 1.3] },
  rainbow: { chance: 0.7, seconds: [25, 40], fadeIn: 4, fadeOut: 6 },
};

/** Lightning needs rain that has set in (the rain number, 0..1). */
export const stormPossible = (p) => p.rain > 0.9;

/** A shooting star needs the sun well under the horizon and a sky that is open: no cloud deck, no rain, snow or haze. */
export const starPossible = (hour, p) => sunDirection(hour)[1] < -0.2 && p.clouds < 0.5 && p.rain + p.snow < 0.01 && p.grey < 0.1;

/** A rainbow needs the sun up and lower than the bow's 42 degrees, or the bow is under the horizon. */
export function rainbowPossible(hour) {
  const y = sunDirection(hour)[1];
  return y > 0.1 && y < 0.6;
}

export function createEvents(seed = 1) {
  return {
    rng: createRng(seed),
    /** { left: seconds the storm still has, next: seconds to the next strike } */
    storm: null,
    /** The last strike: { t: seconds since, power: 0..1 } */
    flash: null,
    /** Thunder on its way: [{ wait: seconds, near: 0..1 }] */
    thunder: [],
    /** { t, seconds, peak } */
    gust: null,
    /** { t, seconds, side: -1..1 across the view, height: 0..1 up the visible sky, dir: -1 | 1, slope: how steeply it falls } */
    star: null,
    /** { t, seconds } */
    rainbow: null,
    /** True from when rain has set in until it has gone again. */
    rained: false,
  };
}

/** Brightness of a strike `t` seconds after it: a sharp stroke and a longer return stroke, over in EVENTS.storm.flashSeconds. */
export function flashAt(t) {
  if (t < 0 || t >= EVENTS.storm.flashSeconds) return 0;
  const first = Math.exp(-t / 0.05);
  const second = t < 0.16 ? 0 : 0.75 * Math.exp(-(t - 0.16) / 0.13);
  return Math.max(first, second) * (1 - t / EVENTS.storm.flashSeconds);
}

const chance = (rng, rate, dt) => rand(rng) < rate * dt;

/**
 * Advance the events by `dt` seconds at `hour` under the weather numbers `p` (weatherParams).
 * Returns what happened on this frame, usually nothing:
 *   { type: 'storm' | 'gust' | 'star' | 'rainbow' }   one began (say its EVENT_LABELS line)
 *   { type: 'lightning', near }                       a strike, near 0 (far) .. 1 (overhead)
 *   { type: 'thunder', near }                         its thunder arrives
 */
export function tickEvents(ev, dt, hour, p) {
  const out = [];
  const { rng } = ev;

  // Thunderstorm.
  if (ev.flash) {
    ev.flash.t += dt;
    if (ev.flash.t >= EVENTS.storm.flashSeconds) ev.flash = null;
  }
  if (ev.storm) {
    ev.storm.left -= dt;
    ev.storm.next -= dt;
    if (!stormPossible(p) || ev.storm.left <= 0) ev.storm = null;
    else if (ev.storm.next <= 0) {
      const near = rand(rng);
      ev.storm.next = randBetween(rng, ...EVENTS.storm.gap);
      ev.flash = { t: 0, power: lerp(0.55, 1, near) };
      ev.thunder.push({ wait: lerp(EVENTS.storm.thunderDelay[1], EVENTS.storm.thunderDelay[0], near), near });
      out.push({ type: 'lightning', near });
    }
  } else if (stormPossible(p) && chance(rng, EVENTS.storm.rate, dt)) {
    ev.storm = { left: randBetween(rng, ...EVENTS.storm.seconds), next: randBetween(rng, ...EVENTS.storm.firstStrike) };
    out.push({ type: 'storm' });
  }
  // Thunder that is on its way still arrives after the storm has passed.
  for (const th of ev.thunder) th.wait -= dt;
  while (ev.thunder.length && ev.thunder[0].wait <= 0) out.push({ type: 'thunder', near: ev.thunder.shift().near });
  ev.thunder.sort((a, b) => a.wait - b.wait);

  // Gust of wind.
  if (ev.gust) {
    ev.gust.t += dt;
    if (ev.gust.t >= ev.gust.seconds) ev.gust = null;
  } else if (chance(rng, EVENTS.gust.rate * (0.4 + 1.6 * p.wind), dt)) {
    ev.gust = { t: 0, seconds: randBetween(rng, ...EVENTS.gust.seconds), peak: randBetween(rng, ...EVENTS.gust.peak) };
    out.push({ type: 'gust' });
  }

  // Shooting star.
  if (ev.star) {
    ev.star.t += dt;
    if (ev.star.t >= ev.star.seconds) ev.star = null;
  } else if (starPossible(hour, p) && chance(rng, EVENTS.star.rate, dt)) {
    ev.star = {
      t: 0,
      seconds: randBetween(rng, ...EVENTS.star.seconds),
      side: randBetween(rng, -0.7, 0.7),
      height: rand(rng),
      dir: rand(rng) < 0.5 ? -1 : 1,
      slope: randBetween(rng, 0.2, 0.55),
    };
    out.push({ type: 'star' });
  }

  // Rainbow: decided once, on the frame the rain has gone.
  if (p.rain > 0.9) ev.rained = true;
  else if (ev.rained && p.rain < 0.25) {
    ev.rained = false;
    if (!ev.rainbow && rainbowPossible(hour) && rand(rng) < EVENTS.rainbow.chance) {
      ev.rainbow = { t: 0, seconds: randBetween(rng, ...EVENTS.rainbow.seconds) };
      out.push({ type: 'rainbow' });
    }
  }
  if (ev.rainbow) {
    ev.rainbow.t += dt;
    // It goes if the rain comes back or the sun leaves the place a bow needs.
    if (ev.rainbow.t >= ev.rainbow.seconds || p.rain > 0.5 || !rainbowPossible(hour)) ev.rainbow = null;
  }
  return out;
}

/**
 * What the events ask of the picture right now:
 *   flash    0..1 lightning
 *   wind     added to the weather's wind number
 *   star     null or { t: 0..1 along its path, side, height, dir, slope }
 *   rainbow  0..1 how much of it shows
 */
export function eventEffects(ev) {
  let wind = 0;
  if (ev.gust) {
    // Up in a fifth of its time, down over the rest.
    const k = ev.gust.t / ev.gust.seconds;
    const shape = k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8;
    wind = ev.gust.peak * shape * shape * (3 - 2 * shape);
  }
  let rainbow = 0;
  if (ev.rainbow) {
    const { t, seconds } = ev.rainbow;
    rainbow = clamp01(Math.min(t / EVENTS.rainbow.fadeIn, (seconds - t) / EVENTS.rainbow.fadeOut));
  }
  const s = ev.star;
  return {
    flash: ev.flash ? flashAt(ev.flash.t) * ev.flash.power : 0,
    wind,
    star: s ? { t: clamp01(s.t / s.seconds), side: s.side, height: s.height, dir: s.dir, slope: s.slope } : null,
    rainbow,
  };
}

const FLASH_COLOR = [0.86, 0.91, 1];
const mixHex = (hex, to, k) => {
  const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const m = (i) => Math.round(lerp(c[i], to[i] * 255, k));
  return (m(0) << 16) | (m(1) << 8) | m(2);
};

/**
 * A look (skyLook) lit by lightning of strength `flash` 0..1: a cold burst in the key light and the sky light,
 * the eye caught open, the haze lit from inside. With no flash the look comes back untouched.
 */
export function flashLook(look, flash) {
  if (!(flash > 0.004)) return look;
  const f = clamp01(flash);
  return {
    ...look,
    key: look.key + 9 * f,
    keyColor: mixHex(look.keyColor, FLASH_COLOR, clamp01(f * 3)),
    sky: look.sky + 0.9 * f,
    exposure: look.exposure * (1 + 0.35 * f),
    fogColor: mixHex(look.fogColor, FLASH_COLOR, 0.4 * f),
    shadowDarkness: Math.max(look.shadowDarkness, 0.75 * f),
  };
}
