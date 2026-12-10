import test from 'node:test';
import assert from 'node:assert/strict';
import { LIGHT, groundLight } from '../src/logic/light.js';
import {
  DAY_SECONDS, SKIP_HOURS, WEATHERS, WEATHER_BLEND, WEATHER_CYCLE, WEATHER_HOLD, WEATHER_LABELS, WEATHER_PARAMS,
  createClock, createWeather, daylight, formatClock, nextWeather, rgbToHex, skipTime, skyLook, sunDirection,
  tickClock, tickWeather, twilight, weatherParams,
} from '../src/logic/weather.js';

const DT = 1 / 60;
const run = (fn, seconds) => {
  for (let t = 0; t < seconds - 1e-9; t += DT) fn();
};

test('clock: a day takes DAY_SECONDS, wraps at midnight, and reads in ten-minute steps', () => {
  const c = createClock(10);
  run(() => tickClock(c, DT), DAY_SECONDS / 2);
  assert.ok(Math.abs(c.hour - 22) < 1e-6);
  run(() => tickClock(c, DT), DAY_SECONDS / 4);
  assert.ok(Math.abs(c.hour - 4) < 1e-6, 'past midnight');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(7.99), '07:50');
  assert.equal(formatClock(13.5), '13:30');
  assert.equal(formatClock(23.999), '23:50');
  assert.equal(formatClock(24.25), '00:10');
  assert.equal(createClock(-2).hour, 22);
});

test('clock: the time key runs it forward a few hours without a jump', () => {
  const c = createClock(10);
  skipTime(c);
  tickClock(c, DT);
  assert.ok(c.hour - 10 < 0.1, 'not in one frame');
  run(() => tickClock(c, DT), 3);
  assert.ok(Math.abs(c.hour - (10 + SKIP_HOURS + (3 + DT) * 24 / DAY_SECONDS)) < 1e-6);
  assert.equal(c.pending, 0);
  // Presses add up, to a day at most.
  for (let i = 0; i < 20; i++) skipTime(c);
  assert.equal(c.pending, 24);
});

test('sun: up in the east at six, highest in the south at noon, down in the west at eighteen', () => {
  const at = (h) => sunDirection(h);
  for (let h = 0; h < 24; h += 0.5) assert.ok(Math.abs(Math.hypot(...at(h)) - 1) < 1e-9, 'unit length');
  assert.ok(at(6)[0] > 0.99 && Math.abs(at(6)[1]) < 1e-9);
  assert.ok(at(12)[1] > 0.85 && at(12)[2] > 0.4 && Math.abs(at(12)[0]) < 1e-9);
  assert.ok(at(18)[0] < -0.99 && Math.abs(at(18)[1]) < 1e-9);
  assert.ok(at(0)[1] < -0.85 && at(3)[1] < 0 && at(21)[1] < 0);
  assert.ok(at(9)[1] > 0.5 && at(9)[1] < at(11)[1]);
  assert.equal(daylight(12), 1);
  assert.equal(daylight(0), 0);
  assert.ok(daylight(6) > 0 && daylight(6) < 1 && daylight(18.3) < daylight(17.7));
  assert.ok(twilight(6.2) > 0.8 && twilight(18) > 0.8 && twilight(12) === 0 && twilight(0) === 0);
});

test('weather: five states with labels; left alone it walks its cycle, holding and blending each', () => {
  assert.deepEqual(WEATHERS, ['clear', 'overcast', 'rain', 'fog', 'snow']);
  for (const id of WEATHERS) {
    assert.ok(WEATHER_LABELS[id] && WEATHER_PARAMS[id] && WEATHER_HOLD[id] > 20);
    assert.ok(WEATHER_CYCLE.includes(id), `${id} turns up by itself`);
  }
  const w = createWeather();
  assert.equal(w.id, 'clear');
  assert.deepEqual(weatherParams(w), { ...WEATHER_PARAMS.clear, wet: 0, cover: 0 });
  const seen = ['clear'];
  let seconds = 0;
  while (seen.length < WEATHER_CYCLE.length + 1) {
    const changed = tickWeather(w, DT);
    seconds += DT;
    if (changed) seen.push(changed);
    assert.ok(seconds < 900, 'keeps moving');
  }
  assert.deepEqual(seen, [...WEATHER_CYCLE, WEATHER_CYCLE[0]]);
  const whole = WEATHER_CYCLE.reduce((s, id) => s + WEATHER_HOLD[id] + WEATHER_BLEND, 0) - WEATHER_BLEND; // it starts settled
  assert.ok(Math.abs(seconds - whole) < 1, `one round takes ${whole} s`);
});

test('weather: a change is a blend with no jump in any number', () => {
  const w = createWeather();
  let last = weatherParams(w);
  nextWeather(w); // overcast
  for (let i = 0; i < (WEATHER_BLEND * 2) * 60; i++) {
    if (i === 200) assert.equal(nextWeather(w), 'rain'); // pressed again in the middle of the change
    tickWeather(w, DT);
    const p = weatherParams(w);
    for (const k of Object.keys(p)) {
      const span = Math.max(...WEATHERS.map((id) => WEATHER_PARAMS[id][k] ?? 1)) - Math.min(...WEATHERS.map((id) => WEATHER_PARAMS[id][k] ?? 0));
      assert.ok(Math.abs(p[k] - last[k]) <= span * 0.012 + 1e-9, `${k} jumped ${last[k]} -> ${p[k]}`);
    }
    last = p;
  }
  assert.equal(w.id, 'rain');
  const settled = weatherParams(w);
  for (const k of Object.keys(WEATHER_PARAMS.rain)) assert.ok(Math.abs(settled[k] - WEATHER_PARAMS.rain[k]) < 1e-9);
});

test('weather: the key steps through all five and wraps; the automatic cycle carries on from there', () => {
  const w = createWeather();
  const pressed = [];
  for (let i = 0; i < 5; i++) pressed.push(nextWeather(w));
  assert.deepEqual(pressed, ['overcast', 'rain', 'fog', 'snow', 'clear']);
  nextWeather(w); // overcast
  nextWeather(w); // rain
  let changed = null;
  for (let i = 0; i < (WEATHER_BLEND + WEATHER_HOLD.rain + 1) * 60 && !changed; i++) changed = tickWeather(w, DT);
  assert.equal(changed, 'overcast', 'after rain the cycle goes on to what follows rain in it');
});

test('weather: rain wets the ground in seconds and it dries in minutes; snow settles and melts', () => {
  const w = createWeather('rain');
  run(() => tickWeather(w, DT), 10);
  assert.ok(w.wet > 0.95, `wet after ten seconds of rain: ${w.wet}`);
  assert.equal(w.cover, 0);
  while (w.id !== 'clear') nextWeather(w);
  run(() => tickWeather(w, DT), 15);
  assert.ok(w.wet > 0.5, 'still wet a little after the rain stops');
  run(() => tickWeather(w, DT), 50);
  assert.ok(w.wet < 0.05, 'dry a minute later');
  nextWeather(w); nextWeather(w); nextWeather(w); nextWeather(w);
  assert.equal(w.id, 'snow');
  run(() => tickWeather(w, DT), 30);
  assert.ok(w.cover > 0.9 && w.wet < 0.05);
  assert.equal(weatherParams(w).cover, w.cover);
});

test('look: a clear late morning is the tuned daylight balance', () => {
  const look = skyLook(10);
  assert.ok(Math.abs(look.key - LIGHT.sun) < 1e-9 && Math.abs(look.sky - LIGHT.sky) < 1e-9);
  assert.ok(Math.abs(look.fill - LIGHT.fill) < 1e-9 && Math.abs(look.exposure - LIGHT.exposure) < 1e-9);
  assert.equal(look.shadowDarkness, LIGHT.shadowDarkness);
  assert.equal(look.keyColor, 0xfff1d8);
  assert.equal(look.fogColor, 0xcfe4f2);
  assert.equal(look.lamps, 0);
  assert.deepEqual(look.keyDirection, look.sunDirection);
  // The shadow is as visible as the light balance promises.
  const g = groundLight({ ...LIGHT, sun: look.key, fill: look.fill, sky: look.sky, shadowDarkness: look.shadowDarkness }, look.keyDirection);
  assert.ok(g.ratio < 0.5);
});

test('look: through the day the key light never comes from below, fades at the horizon, and lamps come on at dusk', () => {
  let last = skyLook(0);
  for (let h = 0; h <= 24; h += 1 / 60) {
    const look = skyLook(h);
    assert.ok(look.keyDirection[1] >= -1e-9, `key light from below at ${h}`);
    assert.ok(look.key >= 0 && look.key <= LIGHT.sun + 1e-9);
    // No jumps: the sun hands over to the moon at zero brightness.
    assert.ok(Math.abs(look.key - last.key) < 0.25, `key jumped at ${h}`);
    assert.ok(Math.abs(look.sky - last.sky) < 0.01 && Math.abs(look.exposure - last.exposure) < 0.01);
    assert.ok(Math.abs(look.lamps - last.lamps) < 0.05);
    last = look;
  }
  assert.ok(skyLook(6.02).key < 0.3 && skyLook(18).key < 0.05, 'nothing at the horizon');
  const night = skyLook(0);
  assert.equal(night.lamps, 1);
  assert.ok(night.key > 0.8 && night.key < 2 && night.sky < 0.08 && night.day === 0, 'moonlight');
  assert.ok(night.keyDirection[1] > 0.8 && night.sunDirection[1] < -0.8);
  assert.ok(night.exposure > LIGHT.exposure, 'the eye opens up at night');
  assert.ok((night.fogColor & 0xff) < 40 && (night.fogColor >> 16) < 20, 'dark blue haze');
  assert.equal(skyLook(12).lamps, 0);
  assert.ok(skyLook(17.5).lamps > 0.3 && skyLook(18.5).lamps > 0.95 && skyLook(7.6).lamps < 0.1);
  // Dusk is warm.
  const dusk = skyLook(17.6);
  assert.ok((dusk.keyColor >> 16) > 240 && (dusk.keyColor & 0xff) < 140, 'orange sun');
  assert.ok((dusk.fogColor >> 16) > (dusk.fogColor & 0xff), 'warm haze');
});

test('look: each weather does what it says', () => {
  const noon = (id) => skyLook(12, WEATHER_PARAMS[id]);
  const clear = noon('clear');
  for (const id of ['overcast', 'rain', 'fog', 'snow']) {
    const look = noon(id);
    assert.ok(look.key < clear.key * 0.4, `${id}: the sun is behind cloud`);
    assert.ok(look.shadowDarkness < clear.shadowDarkness * 0.5, `${id}: soft shadows`);
    assert.ok(look.fogFar < clear.fogFar, `${id}: shorter view`);
    const r = look.fogColor >> 16;
    const b = look.fogColor & 0xff;
    assert.ok(Math.abs(r - b) < 30, `${id}: grey haze`);
  }
  assert.ok(noon('fog').fogFar < 60 && noon('fog').fogNear < 5, 'fog: tens of metres');
  assert.ok(noon('rain').lamps > 0.3 && noon('fog').lamps > 0.3 && clear.lamps === 0, 'lamps on in the murk');
  assert.equal(WEATHER_PARAMS.rain.rain, 1);
  assert.equal(WEATHER_PARAMS.snow.snow, 1);
  for (const id of ['clear', 'overcast', 'fog']) assert.equal(WEATHER_PARAMS[id].rain + WEATHER_PARAMS[id].snow, 0);
  assert.ok(WEATHER_PARAMS.rain.wind > WEATHER_PARAMS.clear.wind && WEATHER_PARAMS.fog.wind < WEATHER_PARAMS.clear.wind);
  assert.ok(WEATHER_PARAMS.overcast.clouds > 0.9 && WEATHER_PARAMS.clear.clouds < 0.5);
  assert.equal(rgbToHex([1, 0.5, 0]), 0xff8000);
  assert.equal(rgbToHex([2, -1, 0.2]), 0xff0033);
});
