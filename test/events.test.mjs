import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY_SECONDS, WEATHER_PARAMS, createClock, createWeather, skyLook, sunDirection, tickClock, tickWeather, weatherParams,
} from '../src/logic/weather.js';
import {
  EVENTS, EVENT_LABELS, createEvents, eventEffects, flashAt, flashLook, rainbowPossible, starPossible, stormPossible, tickEvents,
} from '../src/logic/events.js';

const DT = 1 / 30;
const P = WEATHER_PARAMS;

/** Tick events under fixed conditions for `seconds`; returns the counts of what happened, by type. */
const under = (ev, seconds, hour, p, each = null) => {
  const n = {};
  for (let t = 0; t < seconds; t += DT) {
    for (const e of tickEvents(ev, DT, hour, p)) {
      n[e.type] = (n[e.type] || 0) + 1;
      if (each) each(e, t);
    }
  }
  return n;
};

/** A week of weather on the clock with events on top: counts by type, and every event with what it met. */
const week = (seed, days = 7) => {
  const w = createWeather('clear', seed);
  const c = createClock(10);
  const ev = createEvents(seed * 31 + 5);
  const n = { storm: 0, lightning: 0, thunder: 0, gust: 0, star: 0, rainbow: 0 };
  const log = [];
  let maxWind = 0;
  for (let t = 0; t < days * DAY_SECONDS; t += DT) {
    tickClock(c, DT);
    tickWeather(w, DT, c.hour);
    const p = weatherParams(w);
    for (const e of tickEvents(ev, DT, c.hour, p)) {
      n[e.type]++;
      log.push({ type: e.type, near: e.near, t, hour: c.hour, id: w.id, p });
    }
    maxWind = Math.max(maxWind, eventEffects(ev).wind);
  }
  return { n, log, maxWind };
};

test('events: every event that starts has a line to say', () => {
  for (const type of ['storm', 'gust', 'star', 'rainbow']) assert.ok(EVENT_LABELS[type].length > 1 && EVENTS[type]);
  assert.equal(EVENT_LABELS.lightning, undefined, 'a strike is seen and heard, not announced');
});

test('events: the same seed gives the same events, another seed others', () => {
  const story = (seed) => week(seed, 2).log.map((e) => `${e.type}@${e.t.toFixed(2)}`);
  assert.deepEqual(story(4), story(4));
  assert.ok(story(4).length > 10);
  assert.notDeepEqual(story(4), story(5));
});

test('events: lightning only in rain that has set in, and thunder follows every strike', () => {
  assert.ok(stormPossible(P.rain));
  for (const id of ['clear', 'overcast', 'fog', 'snow']) {
    assert.ok(!stormPossible(P[id]));
    const n = under(createEvents(3), 3000, 15, P[id]);
    assert.equal(n.storm, undefined, `a storm under ${id}`);
    assert.equal(n.lightning, undefined);
  }
  // Rain that is only arriving or leaving does not count either.
  assert.ok(!stormPossible({ ...P.rain, rain: 0.6 }));

  const ev = createEvents(3);
  const strikes = [];
  const thunders = [];
  const n = under(ev, 600, 15, P.rain, (e, t) => {
    if (e.type === 'lightning') {
      strikes.push({ t, near: e.near });
      assert.ok(e.near >= 0 && e.near < 1);
      assert.ok(eventEffects(ev).flash > 0.5, 'the flash is at its brightest on the frame of the strike');
    }
    if (e.type === 'thunder') thunders.push({ t, near: e.near });
  });
  assert.ok(n.storm >= 3 && n.lightning >= 3 * n.storm - 2, `storms ${n.storm}, strikes ${n.lightning}`);
  // Each thunder belongs to a strike, later by the delay its distance gives: near ones sooner.
  for (const th of thunders) {
    const strike = strikes.find((s) => s.near === th.near);
    const delay = th.t - strike.t;
    assert.ok(delay > EVENTS.storm.thunderDelay[0] - 0.05 && delay < EVENTS.storm.thunderDelay[1] + 0.05, `thunder after ${delay} s`);
    assert.ok(Math.abs(delay - (3.2 - 2.8 * th.near)) < 0.05);
  }
  assert.ok(thunders.length >= strikes.length - 1);

  // The rain stops in the middle of a storm: no more strikes, but thunder already on its way still arrives.
  const stop = createEvents(8);
  let struck = false;
  for (let t = 0; t < 400 && !struck; t += DT) struck = tickEvents(stop, DT, 15, P.rain).some((e) => e.type === 'lightning');
  assert.ok(struck);
  const after = under(stop, 60, 15, P.overcast);
  assert.equal(after.lightning, undefined);
  assert.equal(after.thunder, 1);
  assert.equal(stop.storm, null);
});

test('events: a flash is two quick strokes and over in well under a second; it lights the look coldly', () => {
  assert.equal(flashAt(-1), 0);
  assert.equal(flashAt(0), 1);
  assert.ok(flashAt(0.14) < 0.1, 'dark between the strokes');
  assert.ok(flashAt(0.17) > 0.4, 'the return stroke');
  assert.equal(flashAt(EVENTS.storm.flashSeconds), 0);
  for (let t = 0; t < 1; t += 0.01) assert.ok(flashAt(t) >= 0 && flashAt(t) <= 1);

  const look = skyLook(21, P.rain);
  assert.equal(flashLook(look, 0), look, 'no flash, nothing touched');
  const lit = flashLook(look, 1);
  assert.ok(lit.key > look.key + 5 && lit.sky > look.sky + 0.5 && lit.exposure > look.exposure * 1.2);
  assert.ok((lit.fogColor & 0xff) > (look.fogColor & 0xff) + 60, 'the dark haze lights up');
  assert.ok((lit.keyColor & 0xff) >= (lit.keyColor >> 16), 'cold light');
  assert.deepEqual(lit.keyDirection, look.keyDirection);
  assert.equal(lit.lamps, look.lamps);
  const half = flashLook(look, 0.5);
  assert.ok(half.key > look.key && half.key < lit.key);
});

test('events: a gust raises the wind for some seconds and lets it down again without a jump', () => {
  const ev = createEvents(2);
  let started = 0;
  let last = 0;
  let peak = 0;
  let seconds = 0;
  for (let t = 0; t < 3000; t += DT) {
    if (tickEvents(ev, DT, 12, P.clear).some((e) => e.type === 'gust')) started++;
    const { wind } = eventEffects(ev);
    assert.ok(wind >= 0 && wind <= EVENTS.gust.peak[1]);
    assert.ok(Math.abs(wind - last) < 0.06, `wind jumped ${last} -> ${wind}`);
    if (wind > 0) seconds += DT;
    peak = Math.max(peak, wind);
    last = wind;
  }
  assert.ok(started >= 5, `gusts in 3000 s of clear weather: ${started}`);
  assert.ok(peak > EVENTS.gust.peak[0], 'it reaches its peak');
  const each = seconds / started;
  assert.ok(each > EVENTS.gust.seconds[0] - 1 && each < EVENTS.gust.seconds[1], `a gust lasts ${each} s`);
  // Windy weather gusts more often than still weather.
  const count = (p) => under(createEvents(6), 20000, 12, p).gust;
  assert.ok(count(P.rain) > 1.5 * count(P.fog));
});

test('events: a shooting star only at night under an open sky', () => {
  assert.ok(starPossible(0, P.clear) && starPossible(22, P.clear) && starPossible(3, P.clear));
  for (const hour of [6, 9, 12, 15, 18, 18.6]) assert.ok(!starPossible(hour, P.clear), `by day or at dusk: ${hour}`);
  for (const id of ['overcast', 'rain', 'fog', 'snow']) assert.ok(!starPossible(0, P[id]), `under ${id}`);
  // Half way between clear and overcast is already too much cloud.
  const half = {};
  for (const k of Object.keys(P.clear)) half[k] = (P.clear[k] + P.overcast[k]) / 2;
  assert.ok(!starPossible(0, half));

  assert.equal(under(createEvents(1), 4000, 12, P.clear).star, undefined, 'none at noon');
  for (const id of ['overcast', 'rain', 'fog', 'snow']) assert.equal(under(createEvents(1), 4000, 0, P[id]).star, undefined, `none under ${id}`);

  const ev = createEvents(1);
  let seen = 0;
  let lastT = 0;
  for (let t = 0; t < 2000; t += DT) {
    if (tickEvents(ev, DT, 0, P.clear).some((e) => e.type === 'star')) {
      seen++;
      lastT = 0;
    }
    const { star } = eventEffects(ev);
    if (!star) continue;
    assert.ok(star.t >= lastT && star.t <= 1, 'it runs its path once, forward');
    assert.ok(Math.abs(star.side) <= 0.7 && star.height >= 0 && star.height < 1 && Math.abs(star.dir) === 1 && star.slope > 0);
    lastT = star.t;
  }
  assert.ok(seen > 40 && seen < 160, `stars in 2000 s of clear night: ${seen}`);
});

test('events: a rainbow only when rain ends under a sun that is up but not high', () => {
  assert.ok(rainbowPossible(8) && rainbowPossible(16.5));
  assert.ok(!rainbowPossible(12) && !rainbowPossible(0) && !rainbowPossible(19) && !rainbowPossible(6.05));
  assert.ok(sunDirection(8)[1] < Math.sin((42 * Math.PI) / 180), 'the bow stands above the horizon');
  /** Rain, then none: how many of `n` tries end in a rainbow at `hour`. */
  const tries = (hour, n = 60) => {
    const ev = createEvents(12);
    let bows = 0;
    for (let i = 0; i < n; i++) {
      under(ev, 2, hour, P.rain);
      bows += under(ev, 1, hour, P.overcast).rainbow || 0;
      ev.rainbow = null;
    }
    return bows;
  };
  assert.equal(tries(12), 0, 'sun too high');
  assert.equal(tries(23), 0, 'night');
  const morning = tries(8);
  assert.ok(morning > 60 * 0.5 && morning < 60, `most of the time, not always: ${morning}`);
  // Without rain first there is none, however long it stays dry.
  assert.equal(under(createEvents(12), 3000, 8, P.overcast).rainbow, undefined);

  // It fades in, shows, fades out; and goes at once if the rain comes back.
  const ev = createEvents(12);
  ev.rained = true;
  let bow = false;
  for (let i = 0; i < 40 && !bow; i++) {
    bow = tickEvents(ev, DT, 8, P.overcast).some((e) => e.type === 'rainbow');
    if (!bow) ev.rained = true;
  }
  assert.ok(bow);
  assert.ok(eventEffects(ev).rainbow < 0.05);
  under(ev, 8, 8, P.overcast);
  assert.equal(eventEffects(ev).rainbow, 1);
  under(ev, 1, 8, P.rain);
  assert.equal(eventEffects(ev).rainbow, 0);
});

test('events: over a week of weather every event keeps to its condition and to a sane rate', () => {
  const total = { storm: 0, lightning: 0, gust: 0, star: 0, rainbow: 0 };
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { n, log, maxWind } = week(seed);
    for (const e of log) {
      if (e.type === 'storm' || e.type === 'lightning') {
        // (The state may already be turning into the next: what counts is the rain still falling.)
        assert.ok(e.p.rain > 0.9, `${e.type} in rain of ${e.p.rain}`);
      }
      if (e.type === 'star') {
        assert.ok(sunDirection(e.hour)[1] < -0.2 && e.p.clouds < 0.5, `star at ${e.hour.toFixed(2)}`);
      }
      if (e.type === 'rainbow') assert.ok(e.p.rain < 0.25 && rainbowPossible(e.hour));
    }
    // Per week (seven twelve-minute days): a few storms a day at most, a gust every minute or three,
    // a few stars a night at most, a rainbow now and then.
    assert.ok(n.storm >= 2 && n.storm <= 30, `storms: ${n.storm}`);
    assert.ok(n.lightning >= n.storm && n.lightning <= 8 * n.storm, `strikes: ${n.lightning} in ${n.storm} storms`);
    assert.ok(n.thunder >= n.lightning - 1 && n.thunder <= n.lightning);
    assert.ok(n.gust >= 15 && n.gust <= 80, `gusts: ${n.gust}`);
    assert.ok(n.star >= 5 && n.star <= 60, `stars: ${n.star}`);
    assert.ok(n.rainbow <= 8, `rainbows: ${n.rainbow}`);
    assert.ok(maxWind <= EVENTS.gust.peak[1]);
    for (const k of Object.keys(total)) total[k] += n[k];
  }
  assert.ok(total.rainbow >= 2, `rainbows in six weeks: ${total.rainbow}`);
});
