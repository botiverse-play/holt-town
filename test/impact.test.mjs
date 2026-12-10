// What a collision does, in numbers: the exchange between two masses, the slide of a struck traffic
// vehicle, a pedestrian's fall and recovery, when a loose body sleeps, and where the props stand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { IMPACT, KNOCK, MASS, SHOVE, SLEEP, createKnock, createShove, exchange, knockDown, riseBlend, shove, slowest, spinFrom, throwVelocity, tickKnock, tickShove, tickSleep } from '../src/logic/impact.js';
import * as L from '../src/logic/layout.js';
import { boxHalfHeight, mulQuat, rollAbout } from '../src/logic/tumble.js';

const DT = 1 / 60;

test('a blow conserves momentum and never adds energy', () => {
  for (const [m1, m2] of [[1300, 1300], [1050, 2600], [1900, 190]]) {
    const v = 10;
    const ex = { ...exchange(m1, m2, v) };
    assert.ok(Math.abs(m1 * ex.own - m2 * ex.other) < 1e-6, 'what one loses the other gains');
    const before = 0.5 * m1 * v * v;
    const after = 0.5 * m1 * (v - ex.own) ** 2 + 0.5 * m2 * ex.other ** 2;
    assert.ok(after <= before + 1e-6, `energy ${after} of ${before}`);
    assert.ok(ex.other > v - ex.own, 'the struck one leaves faster than the striker follows');
  }
  assert.equal(exchange(1300, 1300, -2).impulse, 0, 'parting bodies exchange nothing');
});

test('a van barely notices a scooter, and the scooter is sent flying', () => {
  const ex = exchange(MASS.van, MASS['delivery-scooter'], 10);
  assert.ok(ex.own < 1.5, `the van loses ${ex.own} m/s`);
  assert.ok(ex.other > 10, `the scooter leaves at ${ex.other} m/s`);
  const back = exchange(MASS['delivery-scooter'], MASS.van, 10);
  assert.ok(back.own > 10, 'a scooter into a van bounces back');
});

test('a blow off the middle spins the body, the way the blow turns it, within reason', () => {
  const a = spinFrom(8000, 1.2, 1300, 4.3, 1.8);
  assert.ok(a > 0.5 && a <= IMPACT.maxSpin);
  assert.equal(spinFrom(8000, -1.2, 1300, 4.3, 1.8), -a);
  assert.equal(spinFrom(8000, 0, 1300, 4.3, 1.8), 0);
  assert.equal(spinFrom(1e9, 1, 1300, 4.3, 1.8), IMPACT.maxSpin);
});

test('a struck traffic vehicle slides to a stop, stands, and steers back onto its line', () => {
  const s = createShove();
  assert.equal(tickShove(s, DT), false, 'nothing to do until it is hit');
  shove(s, 6, 0, 2);
  const phases = [];
  let t = 0;
  let farthest = 0;
  while (tickShove(s, DT) && t < 20) {
    t += DT;
    if (phases.at(-1) !== s.phase) phases.push(s.phase);
    farthest = Math.max(farthest, Math.hypot(s.x, s.z));
  }
  assert.deepEqual(phases, ['sliding', 'standing', 'recovering']);
  const expected = (6 * 6) / (2 * SHOVE.friction);
  assert.ok(Math.abs(farthest - expected) < 0.1, `slid ${farthest} m, friction says ${expected}`);
  assert.ok(t > SHOVE.standSec + SHOVE.recoverSec && t < 8, `took ${t} s`);
  assert.deepEqual([s.x, s.z, s.yaw, s.vx, s.vz, s.w], [0, 0, 0, 0, 0, 0], 'exactly back');
  assert.equal(s.phase, 'idle');
});

test('a vehicle hit again while steering back slides again from where it is', () => {
  const s = createShove();
  shove(s, 5, 0, 0);
  while (s.phase !== 'recovering') tickShove(s, DT);
  for (let i = 0; i < 20; i++) tickShove(s, DT);
  const x = s.x;
  assert.ok(x > 0.2);
  shove(s, 0, 4, 0);
  tickShove(s, DT);
  assert.equal(s.phase, 'sliding');
  assert.ok(Math.abs(s.x - x) < 0.01 && s.z > 0, 'no jump');
});

test('a struck pedestrian flies, lands when the body is still, lies, gets up and walks on', () => {
  const k = createKnock();
  assert.equal(tickKnock(k, DT, 0), null, 'standing: nothing happens');
  knockDown(k);
  const events = [];
  let t = 0;
  for (; t < 20 && k.phase !== 'up'; t += DT) {
    const speed = t < 1.2 ? 6 : 0.1; // in the air for 1.2 s, then still
    const ev = tickKnock(k, DT, speed);
    if (ev) events.push([ev, Number(t.toFixed(1))]);
    const u = riseBlend(k);
    assert.ok(u >= 0 && u <= 1);
    if (k.phase === 'flying' || k.phase === 'lying') assert.equal(u, 0);
  }
  assert.deepEqual(events.map((e) => e[0]), ['landed', 'rise', 'up']);
  assert.ok(Math.abs(events[0][1] - (1.2 + KNOCK.restHold)) < 0.15, `landed at ${events[0][1]} s`);
  assert.ok(Math.abs(t - (1.2 + KNOCK.restHold + KNOCK.lieSec + KNOCK.riseSec)) < 0.2, `on their feet after ${t} s`);
  assert.equal(riseBlend(k), 1);
});

test('a body that never comes to rest is still stood up in the end', () => {
  const k = knockDown(createKnock());
  let t = 0;
  while (k.phase === 'flying' && t < 30) {
    tickKnock(k, DT, 5);
    t += DT;
  }
  assert.ok(Math.abs(t - KNOCK.maxFlightSec) < 0.1, `given up on after ${t} s`);
});

test('a pedestrian is thrown the way the car was going, and up, but not into orbit', () => {
  const slow = throwVelocity(4, 0, 1, 0);
  assert.ok(slow[0] > 3 && slow[1] >= KNOCK.lift && slow[2] === 0);
  const fast = throwVelocity(0, 25, 0, 1);
  assert.ok(fast[2] > slow[0], 'harder when the car is faster');
  assert.ok(fast[2] <= 25, 'never faster than the car');
  assert.equal(fast[1], KNOCK.maxLift);
});

test('a loose body sleeps after it has been still a while, and the slowest goes first when over budget', () => {
  const b = { still: 0 };
  let t = 0;
  while (!tickSleep(b, DT, 0.05, 0.1)) t += DT;
  assert.ok(Math.abs(t - SLEEP.holdSec) < 0.05);
  assert.equal(tickSleep(b, DT, 2, 0), false, 'moving again: awake');
  assert.equal(b.still, 0);
  assert.equal(tickSleep(b, DT, 0, 3), false, 'spinning on the spot is not rest');
  assert.equal(slowest(Float32Array.of(3, 0.2, 5, 0.1, 9), 3), 1, 'only the first three count');
  assert.equal(slowest(new Float32Array(4), 0), -1);
});

test('rolling a box a quarter turn puts its side down', () => {
  const half = [0.17, 0.27, 0.17];
  const q = rollAbout([0, 0, 0, 1], 1, 0, Math.PI / 2);
  assert.ok(Math.abs(boxHalfHeight(q, half) - 0.17) < 1e-6, 'lying: its middle is lower');
  const back = rollAbout(q, 1, 0, -Math.PI / 2);
  assert.ok(Math.abs(back[3]) > 0.999999);
  const yaw = [0, Math.sin(0.4), 0, Math.cos(0.4)];
  assert.ok(Math.abs(boxHalfHeight(mulQuat(yaw, q), half) - 0.17) < 1e-6, 'rolled, then turned on the spot: still on its side');
});

test('every prop stands on free ground, off the walkways and clear of the traffic loop', () => {
  const town = createCollisionWorld(pieceColliders);
  assert.ok(L.PROPS.length >= 30, `${L.PROPS.length} props`);
  for (const p of L.PROPS) {
    const kind = L.PROP_KINDS[p.kind];
    assert.ok(kind, `${p.id}: unknown kind ${p.kind}`);
    const r = Math.hypot(kind.half[0], kind.half[2]);
    assert.equal(town.blocked(p.x, p.z, r + 0.1), false, `${p.id} (${p.kind}) is inside something at ${p.x}, ${p.z}`);
    assert.ok(!L.overWater(p.x, p.z), `${p.id} is in the sea`);
    assert.ok(Math.abs(p.x) < L.WORLD.half && Math.abs(p.z) < L.WORLD.half);
    for (const w of L.WALKWAYS) assert.ok(L.distToPolyline(p.x, p.z, w.points) > 0.8 + r, `${p.id} stands on walkway ${w.id}`);
    for (const lane of L.TRAFFIC_LANES) assert.ok(L.distToPolyline(p.x, p.z, lane.points) > 2.2, `${p.id} stands in lane ${lane.id}`);
    for (const c of L.CARS) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) > 3, `${p.id} is under ${c.id}`);
    if (p.tier > 0) {
      const under = L.PROPS.filter((o) => o.tier === p.tier - 1 && o.kind === p.kind && Math.hypot(o.x - p.x, o.z - p.z) < kind.half[0] * 2);
      assert.ok(under.length >= 1, `${p.id} has nothing under it`);
    }
  }
  for (const k of Object.values(L.PROP_KINDS)) assert.ok(k.mass <= 20, 'light enough to be knocked away');
});
