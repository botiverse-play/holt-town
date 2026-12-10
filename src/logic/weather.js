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

/** The order the weather takes when left alone, and how long each state holds before the next (s). */
export const WEATHER_CYCLE = ['clear', 'overcast', 'rain', 'overcast', 'clear', 'fog', 'clear', 'snow'];
export const WEATHER_HOLD = { clear: 80, overcast: 40, rain: 60, fog: 50, snow: 60 };
/** Seconds one state takes to turn into the next. */
export const WEATHER_BLEND = 10;
/** The ground gets wet in seconds and dries in minutes; snow settles and melts about as slowly. */
const WET_RATE = { up: 1 / 8, down: 1 / 45 };
const COVER_RATE = { up: 1 / 20, down: 1 / 40 };

export function createWeather(start = 'clear') {
  return {
    /** The state being held or turned into. */
    id: start,
    /** The blended numbers at the moment the current change began. */
    from: { ...WEATHER_PARAMS[start] },
    t: 1,
    hold: WEATHER_HOLD[start],
    step: Math.max(0, WEATHER_CYCLE.indexOf(start)),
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

function turnTo(w, id) {
  const now = weatherParams(w);
  for (const key of PARAM_KEYS) w.from[key] = now[key];
  w.id = id;
  w.t = 0;
  w.hold = WEATHER_HOLD[id];
}

/** Advance the weather; returns the new state id on the frame it starts to change by itself, else null. */
export function tickWeather(w, dt) {
  let changed = null;
  if (w.t < 1) {
    w.t = Math.min(1, w.t + dt / WEATHER_BLEND);
  } else {
    w.hold -= dt;
    if (w.hold <= 0) {
      w.step = (w.step + 1) % WEATHER_CYCLE.length;
      turnTo(w, WEATHER_CYCLE[w.step]);
      changed = w.id;
    }
  }
  const p = weatherParams(w);
  const toward = (value, target, rate) => value + Math.max(-rate.down * dt, Math.min(rate.up * dt, target - value));
  w.wet = clamp01(toward(w.wet, p.rain, WET_RATE));
  w.cover = clamp01(toward(w.cover, p.snow, COVER_RATE));
  return changed;
}

/** The weather key: on to the next state in WEATHERS, from whatever the sky looks like now. Returns its id. */
export function nextWeather(w) {
  const id = WEATHERS[(WEATHERS.indexOf(w.id) + 1) % WEATHERS.length];
  turnTo(w, id);
  // Pick the automatic cycle up from a matching place, so the weather does not snap back at once.
  const at = WEATHER_CYCLE.indexOf(id);
  if (at >= 0) w.step = at;
  return id;
}

// --- what the renderer is given -------------------------------------------------------------------------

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
  const keyColor = byDay ? mix3(SUN_WHITE, SUN_LOW, smooth(0.42, 0.02, y)) : MOON;
  const gloom = clamp01(1 - p.sun) * clamp01(p.grey);
  const haze = mix3(mix3(HAZE_DAY, HAZE_DUSK, dusk * (1 - p.grey) * 0.8), HAZE_GREY, p.grey);
  return {
    sunDirection: sun,
    keyDirection,
    key,
    keyColor: rgbToHex(keyColor),
    fill: light.fill * day * p.sun,
    sky: lerp(0.05, light.sky, day) * p.sky,
    environment: lerp(0.12, light.environment, day),
    exposure: lerp(0.9, light.exposure, day),
    shadowDarkness: light.shadowDarkness * p.shadow * (byDay ? 1 : 0.6),
    fogColor: rgbToHex(mix3(HAZE_NIGHT, haze, day)),
    fogNear: p.fogNear,
    fogFar: p.fogFar,
    lamps: Math.max(1 - smooth(0, 0.28, y), gloom * 0.7),
    day,
  };
}
