// Time of day and weather: the clock, the sun's path, the weather state machine and the numbers the
// renderer is driven with. Pure logic; src/sky.js applies them to the engine.
import { LIGHT } from './light.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// --- clock ----------------------------------------------------------------------------------------

/** Real seconds one day in town takes. */
export const DAY_SECONDS = 720;
/** Hours the clock runs ahead per press of the time key, and how fast it gets there (hours per second). */
export const SKIP_HOURS = 3;
const SKIP_RATE = 2.5;

export function createClock(hour = 10) {
  return { hour: ((hour % 24) + 24) % 24, pending: 0 };
}

/** Advance the clock by `dt` real seconds (plus whatever the time key has queued). */
export function tickClock(clock, dt) {
  let step = (dt * 24) / DAY_SECONDS;
  if (clock.pending > 0) {
    const fast = Math.min(clock.pending, SKIP_RATE * dt);
    clock.pending -= fast;
    step += fast;
  }
  clock.hour = (clock.hour + step) % 24;
  return clock;
}

/** The time key: run the clock forward a few hours, quickly but not in one jump. */
export function skipTime(clock, hours = SKIP_HOURS) {
  clock.pending = Math.min(24, clock.pending + hours);
  return clock;
}

/** "07:40": the clock in ten-minute steps, so the display does not flicker. */
export function formatClock(hour) {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 6) * 10;
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// --- sun ------------------------------------------------------------------------------------------

/** How high the sun stands at noon (rad). */
const NOON_ELEVATION = (62 * Math.PI) / 180;

/**
 * Unit direction to the sun at `hour`: up in the east (+X) at 06:00, highest in the south (+Z) at noon,
 * down in the west at 18:00, under the horizon (y < 0) through the night.
 */
export function sunDirection(hour) {
  const a = ((hour - 6) / 24) * Math.PI * 2;
  const s = Math.sin(a);
  return [Math.cos(a), s * Math.sin(NOON_ELEVATION), s * Math.cos(NOON_ELEVATION)];
}

/** 0 at night .. 1 in full daylight, from the sun's height. */
export function daylight(hour) {
  return smooth(-0.1, 0.22, sunDirection(hour)[1]);
}

/** 0..1: how much of the low-sun colour (dawn, dusk) is in the light. */
export function twilight(hour) {
  const y = sunDirection(hour)[1];
  return clamp01(1 - Math.abs(y - 0.04) / 0.3);
}

// --- weather --------------------------------------------------------------------------------------

/** The states, in the order the weather key steps through them. */
export const WEATHERS = ['clear', 'overcast', 'rain', 'fog', 'snow'];
export const WEATHER_LABELS = { clear: '晴', overcast: '阴', rain: '雨', fog: '雾', snow: '雪' };

/**
 * What each state asks of the renderer.
 *   clouds / density  cloud cover and thickness        sun / sky   multipliers on the key light and the sky light
 *   shadow            multiplier on shadow darkness    fogNear / fogFar  haze distances on the ground (m)
 *   grey              0..1 haze colour from sky blue toward flat grey
 *   rain / snow       0..1 precipitation               wind        0..1
 *   turbidity         atmospheric haze of the physical sky
 */
export const WEATHER_PARAMS = {
  clear: { clouds: 0.4, density: 0.6, sun: 1, sky: 1, shadow: 1, fogNear: 90, fogFar: 330, grey: 0, rain: 0, snow: 0, wind: 0.25, turbidity: 2.2 },
  overcast: { clouds: 0.93, density: 1.35, sun: 0.3, sky: 1.3, shadow: 0.4, fogNear: 70, fogFar: 260, grey: 0.55, rain: 0, snow: 0, wind: 0.5, turbidity: 5 },
  rain: { clouds: 0.97, density: 1.5, sun: 0.16, sky: 1.15, shadow: 0.25, fogNear: 28, fogFar: 170, grey: 0.75, rain: 1, snow: 0, wind: 0.85, turbidity: 7 },
  fog: { clouds: 0.8, density: 1, sun: 0.3, sky: 1.3, shadow: 0.25, fogNear: 3, fogFar: 52, grey: 0.92, rain: 0, snow: 0, wind: 0.1, turbidity: 9 },
  snow: { clouds: 0.9, density: 1.2, sun: 0.34, sky: 1.45, shadow: 0.35, fogNear: 22, fogFar: 150, grey: 0.7, rain: 0, snow: 1, wind: 0.45, turbidity: 6 },
};
const PARAM_KEYS = Object.keys(WEATHER_PARAMS.clear);

/**
 * What each state can turn into by itself. Nothing jumps: clear clouds over before it rains or snows, and rain
 * and snow thin out to an overcast sky before it clears.
 */
export const WEATHER_NEXT = {
  clear: ['overcast', 'fog'],
  overcast: ['clear', 'rain', 'snow', 'fog'],
  rain: ['overcast'],
  fog: ['clear', 'overcast'],
  snow: ['overcast'],
};
/** How long each state holds before the next: [least, most] seconds, drawn evenly between. */
export const WEATHER_HOLD = { clear: [60, 150], overcast: [25, 55], rain: [45, 100], fog: [35, 70], snow: [45, 90] };
/** Seconds one state takes to turn into the next. */
export const WEATHER_BLEND = 10;
/** Snow falls from this hour of the evening to this hour of the morning, and at no other time. */
export const SNOW_HOURS = { from: 20, to: 8 };
/** The ground gets wet in seconds and dries in minutes; snow settles and melts about as slowly. */
const WET_RATE = { up: 1 / 8, down: 1 / 45 };
const COVER_RATE = { up: 1 / 20, down: 1 / 40 };

/**
 * A small seeded random source (mulberry32) whose whole state is one integer, so the things that own one stay
 * plain data. Logic never calls Math.random: the same seed gives the same weather and the same events.
 */
export function createRng(seed = 1) {
  return { s: seed >>> 0 };
}

/** The next number in [0, 1). */
export function rand(rng) {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let x = Math.imul(rng.s ^ (rng.s >>> 15), 1 | rng.s);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

/** Evenly between `a` and `b`. */
export const randBetween = (rng, a, b) => a + (b - a) * rand(rng);

/** A bell around `peak` (hours) that wraps at midnight: 1 at the peak, about 0.37 `width` hours away. */
function around(hour, peak, width) {
  const d = Math.abs(((hour - peak + 36) % 24) - 12);
  return Math.exp(-((d / width) ** 2));
}

/**
 * How likely each state is at `hour`, relative to the others it competes with (0 = cannot start now):
 * clear peaks around midday, rain through the afternoon and evening, fog around dawn and hardly otherwise,
 * snow only inside SNOW_HOURS.
 */
export function weatherChance(id, hour) {
  const h = ((hour % 24) + 24) % 24;
  if (id === 'clear') return 1 + 1.6 * around(h, 12.5, 4);
  if (id === 'rain') return 0.35 + 1.5 * around(h, 17.5, 4.5);
  if (id === 'fog') return 0.015 + 3 * around(h, 6, 1.8);
  if (id === 'snow') return h >= SNOW_HOURS.from || h < SNOW_HOURS.to ? 0.6 : 0;
  return 1;
}

/** What follows `from` at `hour`: one of WEATHER_NEXT[from], by weatherChance. */
export function pickWeather(from, hour, rng) {
  const options = WEATHER_NEXT[from];
  const weights = options.map((id) => weatherChance(id, hour));
  let r = rand(rng) * weights.reduce((s, v) => s + v, 0);
  for (let i = 0; i < options.length; i++) {
    r -= weights[i];
    if (r < 0) return options[i];
  }
  return options[options.length - 1];
}

/** `seed` decides everything the weather does by itself from here on. */
export function createWeather(start = 'clear', seed = 1) {
  const rng = createRng(seed);
  return {
    /** The state being held or turned into. */
    id: start,
    /** The blended numbers at the moment the current change began. */
    from: { ...WEATHER_PARAMS[start] },
    t: 1,
    hold: randBetween(rng, ...WEATHER_HOLD[start]),
    /** True while the state is one the weather key chose: it then holds its time whatever the hour. */
    byHand: false,
    rng,
    wet: 0,
    cover: 0,
  };
}

/** The numbers right now: `from` blended toward the current state's. */
export function weatherParams(w) {
  const to = WEATHER_PARAMS[w.id];
  const k = smooth(0, 1, w.t);
  const out = {};
  for (const key of PARAM_KEYS) out[key] = lerp(w.from[key], to[key], k);
  out.wet = w.wet;
  out.cover = w.cover;
  return out;
}

function turnTo(w, id, byHand) {
  const now = weatherParams(w);
  for (const key of PARAM_KEYS) w.from[key] = now[key];
  w.id = id;
  w.t = 0;
  w.hold = randBetween(w.rng, ...WEATHER_HOLD[id]);
  w.byHand = byHand;
}

/**
 * Advance the weather at `hour`; returns the new state id on the frame it starts to change by itself, else
 * null. What comes next and how long it holds are drawn from the weather's own seeded source; the hour sets
 * the odds, and ends a state that cannot be at that hour (snow when the morning comes).
 */
export function tickWeather(w, dt, hour = 12) {
  let changed = null;
  if (w.t < 1) {
    w.t = Math.min(1, w.t + dt / WEATHER_BLEND);
  } else {
    w.hold -= dt;
    if (w.hold <= 0 || (!w.byHand && weatherChance(w.id, hour) === 0)) {
      turnTo(w, pickWeather(w.id, hour, w.rng), false);
      changed = w.id;
    }
  }
  const p = weatherParams(w);
  const toward = (value, target, rate) => value + Math.max(-rate.down * dt, Math.min(rate.up * dt, target - value));
  w.wet = clamp01(toward(w.wet, p.rain, WET_RATE));
  w.cover = clamp01(toward(w.cover, p.snow, COVER_RATE));
  return changed;
}

/**
 * The weather key: on to the next state in WEATHERS, from whatever the sky looks like now. Returns its id.
 * The automatic weather carries on from there once the state has held its time.
 */
export function nextWeather(w) {
  const id = WEATHERS[(WEATHERS.indexOf(w.id) + 1) % WEATHERS.length];
  turnTo(w, id, true);
  return id;
}

// --- what the renderer is given -------------------------------------------------------------------------

/**
 * The air of the physical sky, and its clouds. The engine's sky is single scattering, the same on both of
 * its renderers, and takes what it is given literally, so three things are steered here:
 *   - under a low sun the daytime numbers turn the whole sky olive green: the blue scattering (`rayleigh`)
 *     and the weather's haze (`turbidity`) are thinned, the sky stays blue overhead and the clouds take the
 *     warm light;
 *   - in fog (`veil`: the haze closing in under about 150 m) the sky is to be the fog: no blue, haze that
 *     scatters evenly in every direction (`mie`, `mieG`), and no clouds to stand sharp above a town that is
 *     hidden at fifty metres;
 *   - at night the clouds are lit by a sun that is under the horizon and come out brown: they are given
 *     the colour of a night sky instead.
 */
const AIR = {
  rayleigh: 1.3, lowSunRayleigh: 0.6, lowSunHaze: 0.45,
  mie: 0.012, mieG: 0.82,
  fog: { rayleigh: 0.2, turbidity: 10, mie: 0.1, mieG: 0.2 },
};
const CLOUD = { lit: [1, 1, 1], shade: [0.392, 0.455, 0.545], nightLit: [0.357, 0.435, 0.604], nightShade: [0.102, 0.133, 0.212], silver: 0.65 };
/** The sky light left at night (same scale as LIGHT.sky: 0.05 * pi, see src/logic/light.js). */
const NIGHT_SKY = 0.16;
/** The eye opens up at night: half as far again as by day (LIGHT.exposure). */
const NIGHT_EXPOSURE = 0.77;
const SUN_WHITE = [1, 0.945, 0.847]; // 0xfff1d8
const SUN_LOW = [1, 0.56, 0.3];
const MOON = [0.62, 0.72, 1];
const HAZE_DAY = [0.812, 0.894, 0.949]; // 0xcfe4f2
const HAZE_GREY = [0.72, 0.75, 0.78];
const HAZE_DUSK = [0.95, 0.66, 0.5];
const HAZE_NIGHT = [0.035, 0.05, 0.09];

/** Linear-ish [r, g, b] in 0..1 -> 0xRRGGBB. */
export function rgbToHex(c) {
  const b = (v) => Math.round(clamp01(v) * 255);
  return (b(c[0]) << 16) | (b(c[1]) << 8) | b(c[2]);
}

/**
 * Everything the scene is lit and hazed with at `hour` under weather numbers `p` (from `weatherParams`):
 *   sunDirection   where the sun is (for the sky), also below the horizon
 *   keyDirection   where the shadow-casting light is: the sun by day, the moon by night; always above the horizon
 *   key / fill / sky / exposure / shadowDarkness   light intensities, see src/logic/light.js
 *   keyColor, fogColor  0xRRGGBB           fogNear / fogFar  m
 *   rayleigh / turbidity / mie / mieG   the air of the physical sky (see AIR)
 *   cloudCover, cloudColor, cloudShade (0xRRGGBB), cloudSilver   the cloud layer
 *   lamps          0..1 street lamps, windows and headlights
 *   day            0..1 daylight
 */
export function skyLook(hour, p = WEATHER_PARAMS.clear, light = LIGHT) {
  const sun = sunDirection(hour);
  const y = sun[1];
  const day = daylight(hour);
  const dusk = twilight(hour);
  const byDay = y > 0;
  const keyDirection = byDay ? sun : [-sun[0], -sun[1], -sun[2]];
  // The key light fades to nothing at the horizon, which is where the sun hands over to the moon.
  const key = byDay ? light.sun * smooth(0, 0.22, y) * p.sun : 1.3 * smooth(0, 0.25, -y) * lerp(0.35, 1, p.sun);
  const low = smooth(0.42, 0.02, y); // 0 with the sun high .. 1 at the horizon and below
  const keyColor = byDay ? mix3(SUN_WHITE, SUN_LOW, low) : MOON;
  const veil = smooth(150, 60, p.fogFar); // 0 in any other weather .. 1 in fog
  const gloom = clamp01(1 - p.sun) * clamp01(p.grey);
  const haze = mix3(mix3(HAZE_DAY, HAZE_DUSK, dusk * (1 - p.grey) * 0.8), HAZE_GREY, p.grey);
  return {
    sunDirection: sun,
    keyDirection,
    key,
    keyColor: rgbToHex(keyColor),
    fill: light.fill * day * p.sun,
    sky: lerp(NIGHT_SKY, light.sky, day) * p.sky,
    environment: lerp(0.12, light.environment, day),
    exposure: lerp(NIGHT_EXPOSURE, light.exposure, day),
    shadowDarkness: light.shadowDarkness * p.shadow * (byDay ? 1 : 0.6),
    fogColor: rgbToHex(mix3(HAZE_NIGHT, haze, day)),
    fogNear: p.fogNear,
    fogFar: p.fogFar,
    rayleigh: lerp(lerp(AIR.rayleigh, AIR.lowSunRayleigh, low), AIR.fog.rayleigh, veil),
    turbidity: lerp(p.turbidity * lerp(1, AIR.lowSunHaze, low), AIR.fog.turbidity, veil),
    mie: lerp(AIR.mie, AIR.fog.mie, veil),
    mieG: lerp(AIR.mieG, AIR.fog.mieG, veil),
    cloudCover: p.clouds * (1 - veil),
    cloudColor: rgbToHex(mix3(CLOUD.nightLit, CLOUD.lit, day)),
    cloudShade: rgbToHex(mix3(CLOUD.nightShade, CLOUD.shade, day)),
    cloudSilver: CLOUD.silver * day,
    lamps: Math.max(1 - smooth(0, 0.28, y), gloom * 0.7),
    day,
  };
}
