import test from 'node:test';
import assert from 'node:assert/strict';
import { LIGHT, groundLight } from '../src/logic/light.js';
import {
  DAY_SECONDS, SKIP_HOURS, SNOW_HOURS, WEATHERS, WEATHER_BLEND, WEATHER_HOLD, WEATHER_LABELS, WEATHER_NEXT, WEATHER_PARAMS,
  createClock, createRng, createWeather, daylight, formatClock, nextWeather, pickWeather, rand, randBetween, rgbToHex, skipTime,
  skyLook, sunDirection, tickClock, tickWeather, twilight, weatherChance, weatherParams,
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

/** Run a weather for `days` with the clock, calling `each(hour, changedId)` every tick. */
const live = (seed, days, each, startHour = 10) => {
  const w = createWeather('clear', seed);
  const c = createClock(startHour);
  const dt = 0.1;
  for (let t = 0; t < days * DAY_SECONDS; t += dt) {
    tickClock(c, dt);
    each(c.hour, tickWeather(w, dt, c.hour), w);
  }
  return w;
};
const nearDawn = (hour) => hour >= 3.5 && hour <= 9;

test('weather: five states with labels; left alone it keeps turning, each state held for a time inside its range', () => {
  assert.deepEqual(WEATHERS, ['clear', 'overcast', 'rain', 'fog', 'snow']);
  for (const id of WEATHERS) {
    assert.ok(WEATHER_LABELS[id] && WEATHER_PARAMS[id] && WEATHER_HOLD[id][0] > 20 && WEATHER_HOLD[id][1] > WEATHER_HOLD[id][0]);
    assert.ok(WEATHER_NEXT[id].length > 0 && !WEATHER_NEXT[id].includes(id), `${id} turns into something else`);
  }
  const w = createWeather();
  assert.equal(w.id, 'clear');
  assert.deepEqual(weatherParams(w), { ...WEATHER_PARAMS.clear, wet: 0, cover: 0 });
  // Fixed at noon, so the hour ends nothing early: every stay is a blend and then a hold inside the range.
  const stays = [];
  let id = 'clear';
  let since = -WEATHER_BLEND; // it starts settled
  for (let t = 0; t < 4000; t += DT) {
    const changed = tickWeather(w, DT, 12);
    if (!changed) continue;
    stays.push({ id, seconds: t - since - WEATHER_BLEND });
    id = changed;
    since = t;
  }
  assert.ok(stays.length > 25, 'keeps moving');
  for (const s of stays) {
    assert.ok(s.seconds > WEATHER_HOLD[s.id][0] - 0.1 && s.seconds < WEATHER_HOLD[s.id][1] + 0.1, `${s.id} held ${s.seconds} s`);
  }
  const lengths = new Set(stays.filter((s) => s.id === 'clear').map((s) => Math.round(s.seconds)));
  assert.ok(lengths.size > 3, 'the hold varies');
});

test('weather: the same seed gives the same weather, another seed another', () => {
  const story = (seed) => {
    const out = [];
    live(seed, 3, (hour, changed) => changed && out.push(`${changed}@${hour.toFixed(3)}`));
    return out;
  };
  assert.deepEqual(story(7), story(7));
  assert.ok(story(7).length > 15);
  assert.notDeepEqual(story(7), story(8));
  // The source itself: numbers in [0, 1), repeatable, spread out.
  const a = createRng(42);
  const b = createRng(42);
  let sum = 0;
  for (let i = 0; i < 5000; i++) {
    const v = rand(a);
    assert.equal(v, rand(b));
    assert.ok(v >= 0 && v < 1);
    sum += v;
  }
  assert.ok(Math.abs(sum / 5000 - 0.5) < 0.02);
  const r = randBetween(createRng(3), 5, 9);
  assert.ok(r >= 5 && r < 9);
});

test('weather: nothing jumps - clear clouds over before rain or snow, and they thin out before it clears', () => {
  assert.ok(!WEATHER_NEXT.clear.includes('rain') && !WEATHER_NEXT.clear.includes('snow'));
  assert.deepEqual(WEATHER_NEXT.rain, ['overcast']);
  assert.deepEqual(WEATHER_NEXT.snow, ['overcast']);
  for (const seed of [1, 2, 3]) {
    let last = 'clear';
    const seen = new Set();
    live(seed, 20, (hour, changed) => {
      if (!changed) return;
      assert.ok(WEATHER_NEXT[last].includes(changed), `${last} -> ${changed}`);
      seen.add(changed);
      last = changed;
    });
    assert.equal(seen.size, WEATHERS.length, 'every state turns up by itself');
  }
  // The draw only ever answers with one of the states allowed, at any hour.
  const rng = createRng(5);
  for (let i = 0; i < 4000; i++) {
    const from = WEATHERS[i % WEATHERS.length];
    assert.ok(WEATHER_NEXT[from].includes(pickWeather(from, (i * 0.37) % 24, rng)));
  }
});

test('weather: the hour sets the odds - no snow by day, fog mostly near dawn, clear at midday, rain later', () => {
  const rng = createRng(11);
  const share = (from, hour, id, n = 4000) => {
    let hits = 0;
    for (let i = 0; i < n; i++) if (pickWeather(from, hour, rng) === id) hits++;
    return hits / n;
  };
  // Many draws at each hour of the day: snow never starts outside its hours.
  for (let h = SNOW_HOURS.to; h < SNOW_HOURS.from; h += 0.25) assert.equal(share('overcast', h, 'snow', 400), 0, `snow drawn at ${h}`);
  assert.equal(weatherChance('snow', 12), 0);
  assert.ok(share('overcast', 2, 'snow') > 0.15);
  assert.ok(share('clear', 6, 'fog') > 0.6 && share('clear', 13, 'fog') < 0.03 && share('clear', 22, 'fog') < 0.03);
  assert.ok(share('overcast', 12.5, 'clear') > 0.6, 'at midday the sky mostly opens');
  assert.ok(share('overcast', 17.5, 'rain') > 2 * share('overcast', 9, 'rain'), 'rain belongs to the afternoon and evening');
  assert.ok(share('overcast', 17.5, 'rain') > share('overcast', 17.5, 'clear'));

  // And lived through: weeks of weather on the clock, over several seeds.
  let fog = 0;
  let fogAtDawn = 0;
  let snowTicks = 0;
  let rainLate = 0;
  let rainEarly = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    live(seed, 28, (hour, changed, w) => {
      if (changed === 'fog') {
        fog++;
        if (nearDawn(hour)) fogAtDawn++;
      }
      if (w.id === 'snow') {
        snowTicks++;
        assert.ok(hour >= SNOW_HOURS.from || hour < SNOW_HOURS.to + 1, `snow at ${hour.toFixed(2)}`);
      }
      if (w.id === 'rain') {
        if (hour >= 13 && hour < 22) rainLate++;
        else if (hour >= 4 && hour < 13) rainEarly++;
      }
    });
  }
  assert.ok(fog > 40 && fogAtDawn / fog > 0.75, `fog near dawn: ${fogAtDawn} of ${fog}`);
  assert.ok(snowTicks > 0, 'it does snow');
  assert.ok(rainLate > 1.5 * rainEarly, `rain late ${rainLate} vs early ${rainEarly}`);
});

test('weather: snow that the night brought ends when the morning comes; snow chosen by hand holds its time', () => {
  const w = createWeather('snow', 3);
  w.hold = 1e9;
  run(() => tickWeather(w, DT, 6), 5);
  assert.equal(w.id, 'snow');
  assert.equal(tickWeather(w, DT, 9), 'overcast');
  const mine = createWeather('fog', 3);
  assert.equal(nextWeather(mine), 'snow');
  let changed = null;
  let seconds = 0;
  while (!changed) {
    changed = tickWeather(mine, DT, 12);
    seconds += DT;
  }
  assert.equal(changed, 'overcast');
  assert.ok(seconds > WEATHER_BLEND + WEATHER_HOLD.snow[0] - 0.1, `snow at noon by hand held ${seconds} s`);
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

test('weather: the key steps through all five and wraps; the automatic weather carries on from there', () => {
  const w = createWeather('clear', 9);
  const pressed = [];
  for (let i = 0; i < 5; i++) pressed.push(nextWeather(w));
  assert.deepEqual(pressed, ['overcast', 'rain', 'fog', 'snow', 'clear']);
  nextWeather(w); // overcast
  nextWeather(w); // rain
  let changed = null;
  let seconds = 0;
  for (; seconds < WEATHER_BLEND + WEATHER_HOLD.rain[1] + 1 && !changed; seconds += DT) changed = tickWeather(w, DT, 15);
  assert.equal(changed, 'overcast', 'after rain it thins out, whoever started the rain');
  assert.ok(seconds > WEATHER_BLEND + WEATHER_HOLD.rain[0] - 0.1, 'and the rain got its time first');
  // From there it is the automatic weather again: it goes on turning by its own rules.
  let last = 'overcast';
  let turns = 0;
  for (let t = 0; t < 1200; t += DT) {
    const next = tickWeather(w, DT, 15);
    if (!next) continue;
    assert.ok(WEATHER_NEXT[last].includes(next), `${last} -> ${next}`);
    last = next;
    turns++;
  }
  assert.ok(turns >= 8);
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
