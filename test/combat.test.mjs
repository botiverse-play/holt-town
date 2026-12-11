// Fighting on foot: the combo state machine, who a blow reaches, how hard it lands, frozen frames and
// camera shake (pure logic), and the moves against the real character asset.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTestScene } from './helpers/engine.mjs';
import {
  CHAINS, CHAIN_AFTER, COMBO_GAP, HITSTOP_SCALE, MOVES, PROPS, SHAKE, addHitStop, addTrauma, aimYaw, cancelCombo, clipTimeOf,
  createCombo, createHitStop, createShake, damageCrate, durationOf, hitStopDt, impactOf, knockDirection, meleeHits, pressAttack,
  shoveSpeed, startSlide, stepShake, stepSlide, tickCombo, tossVelocity, windupOf,
} from '../src/logic/combat.js';
import { ACTION_KEYS } from '../src/logic/input.js';

const DT = 1 / 60;
const chain = CHAINS.fists;
const events = () => ({ strike: null, started: null, ended: false });
const thing = (x, z, extra = {}) => ({ x, y: 0, z, r: 0.3, live: true, ...extra });

/** Run the combo for `seconds`, pressing at the given times; returns what happened, in order. */
function play(combo, seconds, presses = []) {
  const log = [];
  const ev = events();
  let t = 0;
  const due = [...presses];
  while (t < seconds) {
    while (due.length && due[0] <= t + 1e-9) {
      due.shift();
      const id = pressAttack(combo, chain);
      if (id) log.push(`start:${id}`);
    }
    tickCombo(combo, DT, chain, ev);
    if (ev.strike) log.push(`hit:${ev.strike}`);
    if (ev.started) log.push(`start:${ev.started}`);
    if (ev.ended) log.push('end');
    t += DT;
  }
  return log;
}

test('a single press: one jab that lands once, then ends', () => {
  const c = createCombo();
  assert.deepEqual(play(c, 1, [0]), ['start:jab', 'hit:jab', 'end']);
  assert.equal(c.move, null);
});

test('the blow lands quickly: every move hits within a quarter of a second and is over within 0.6 s', () => {
  for (const id of chain) {
    const m = MOVES[id];
    assert.ok(windupOf(m) > 0.08 && windupOf(m) < 0.25, `${id} windup ${windupOf(m)}`);
    assert.ok(durationOf(m) > windupOf(m) + 0.1 && durationOf(m) < 0.6, `${id} duration`);
    assert.ok(Math.abs(clipTimeOf(m, windupOf(m)) - m.hit) < 1e-9);
  }
});

test('repeated presses chain jab -> hook -> kick, each cutting the last recovery short', () => {
  const c = createCombo();
  const log = play(c, 2, [0, 0.05, 0.3, 0.5]);
  assert.deepEqual(log.filter((l) => l.startsWith('start')), ['start:jab', 'start:hook', 'start:kick', 'start:jab']);
  assert.deepEqual(log.filter((l) => l.startsWith('hit')), ['hit:jab', 'hit:hook', 'hit:kick', 'hit:jab']);
  // The hook began as soon as the jab had landed, well before the jab would have run out.
  const c2 = createCombo();
  const ev = events();
  pressAttack(c2, chain);
  pressAttack(c2, chain);
  let t = 0;
  while (!ev.started) {
    tickCombo(c2, DT, chain, ev);
    t += DT;
  }
  assert.ok(t >= windupOf(MOVES.jab) + CHAIN_AFTER - 1e-9 && t < durationOf(MOVES.jab));
});

test('a press mid-move never lands the same blow twice, and a chained move never skips its own blow', () => {
  const c = createCombo();
  const log = play(c, 3, [0, 0.01, 0.02, 0.03, 0.2, 0.21, 0.4, 0.6, 0.8, 1.0]);
  const starts = log.filter((l) => l.startsWith('start')).length;
  const hits = log.filter((l) => l.startsWith('hit')).length;
  assert.equal(starts, hits);
});

test('the chain continues after a short pause and starts over after a long one', () => {
  const c = createCombo();
  const jab = durationOf(MOVES.jab);
  assert.deepEqual(play(c, jab + COMBO_GAP - 0.1, [0]), ['start:jab', 'hit:jab', 'end']);
  assert.equal(pressAttack(c, chain), 'hook', 'within the gap: next in the chain');
  play(c, 2);
  assert.equal(pressAttack(c, chain), 'jab', 'after a rest: from the top');
  assert.equal(c.count, 1);
});

test('cancelling drops the move and the chain', () => {
  const c = createCombo();
  pressAttack(c, chain);
  pressAttack(c, chain);
  cancelCombo(c);
  assert.deepEqual(play(c, 0.5), []);
  assert.equal(pressAttack(c, chain), 'jab');
});

test('a blow reaches what is in front within reach, not what is behind, beside or too far', () => {
  const out = [];
  const jab = MOVES.jab;
  // Facing +Z (yaw 0).
  const targets = [
    thing(0, 1.2), // in front, in reach (reach 1.15 + radius 0.3)
    thing(0, 1.6), // too far
    thing(0, -1), // behind
    thing(1.2, 0), // square to the right: outside an 80 degree arc
    thing(0.5, 0.9), // off to one side but inside the arc
    thing(0, 1, { live: false }), // broken
    thing(0, 1, { y: 2.5 }), // up on a roof
  ];
  assert.equal(meleeHits(0, 0, 0, 0, jab, targets, out), 2);
  assert.deepEqual(out, [4, 0], 'nearest first');
  // The same blow facing +X (yaw 90 degrees) reaches the one to the right instead.
  meleeHits(0, 0, 0, Math.PI / 2, jab, targets, out);
  assert.deepEqual(out, [3]);
  // The hook sweeps wider than the jab.
  const wide = thing(0.95, 0.55);
  assert.equal(meleeHits(0, 0, 0, 0, jab, [wide], out), 0);
  assert.equal(meleeHits(0, 0, 0, 0, MOVES.hook, [wide], out), 1);
  // Something pressed against the body is hit whatever the angle.
  assert.equal(meleeHits(0, 0, 0, 0, jab, [thing(0.2, -0.2)], out), 1);
});

test('aim: turns to the nearest thing in front, ignores what is behind or far', () => {
  const near = thing(0.6, 1.5);
  const far = thing(-0.3, 2.2);
  const yaw = aimYaw(0, 0, 0, 0, [far, near]);
  assert.ok(Math.abs(yaw - Math.atan2(0.6, 1.5)) < 1e-9);
  assert.equal(aimYaw(0, 0, 0, 0, [thing(0, -1.5)]), 0, 'behind: keep facing');
  assert.equal(aimYaw(0, 0, 0, 0, [thing(0, 4)]), 0, 'too far: keep facing');
  assert.equal(aimYaw(0, 0, 0, 0.3, [thing(0, 1.5, { live: false })]), 0.3);
});

test('impact grows with the move: more frozen frames, more shake, both capped', () => {
  const a = impactOf(MOVES.jab, {});
  const b = impactOf(MOVES.kick, {});
  assert.ok(b.power > a.power && b.stop > a.stop && b.trauma > a.trauma);
  assert.ok(a.stop >= 0.04 && b.stop <= 0.12 && b.trauma <= 0.8);
  const heavy = impactOf(MOVES.kick, {}, { power: 5 });
  assert.equal(heavy.stop, 0.12);
  assert.equal(heavy.trauma, 0.8);
});

test('knock direction: away from the striker, pulled toward where the striker faces, unit length', () => {
  const d = knockDirection(0, 0, 0, 1, 1, { x: 0, z: 0 });
  assert.ok(Math.abs(Math.hypot(d.x, d.z) - 1) < 1e-9);
  assert.ok(d.z > d.x && d.x > 0, 'between "away" (diagonal) and "facing" (+Z)');
  const on = knockDirection(2, 3, Math.PI / 2, 2, 3, { x: 0, z: 0 });
  assert.ok(Math.abs(on.x - 1) < 1e-9 && Math.abs(on.z) < 1e-9, 'standing on it: straight ahead');
});

test('a crate takes the three blows of the chain, or one heavy blow, to break', () => {
  const crate = { strength: PROPS.crate.hits };
  assert.equal(damageCrate(crate, MOVES.jab.power), false);
  assert.equal(damageCrate(crate, MOVES.hook.power), false);
  assert.equal(damageCrate(crate, MOVES.kick.power), true);
  assert.equal(damageCrate({ strength: PROPS.crate.hits }, 4), true);
  for (let i = 0, c = { strength: PROPS.crate.hits }; i < 3; i++) assert.equal(damageCrate(c, 1), false, 'three jabs do not');
});

test('a shoved crate slides about the promised distance and stops, at any frame rate', () => {
  for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
    const vel = startSlide({ x: 0, y: 0 }, 0, 1, 1.5);
    const moved = { x: 0, y: 0 };
    let z = 0;
    let n = 0;
    let going = true;
    while (going && n++ < 1000) {
      going = stepSlide(vel, dt, moved);
      z += moved.y;
    }
    assert.ok(n * dt < 1, 'it comes to rest within a second');
    assert.ok(Math.abs(z - PROPS.crate.slide * 1.5) < 0.03, `slid ${z} at dt ${dt}`);
    assert.equal(moved.x, 0);
    assert.equal(vel.x, 0);
    assert.equal(vel.y, 0);
  }
});

test('a struck cone goes forward and up, further for a harder blow', () => {
  const a = tossVelocity(1, 0, MOVES.jab.power, [0, 0, 0]);
  const b = tossVelocity(1, 0, MOVES.kick.power, [0, 0, 0]);
  assert.ok(a[0] > 2 && a[1] > 2 && a[2] === 0);
  assert.ok(b[0] > a[0] && b[1] > a[1]);
  assert.deepEqual(tossVelocity(0, 1, 99, [0, 0, 0]), tossVelocity(0, 1, 3.5, [0, 0, 0]), 'capped');
  assert.ok(shoveSpeed(1) > 2.4 && shoveSpeed(99) <= 5.2, 'a pedestrian is shoved faster than it walks, within reason');
});

test('frozen frames: game time nearly stops for the length asked, then runs again; real time is not lost', () => {
  const stop = createHitStop();
  assert.equal(hitStopDt(stop, DT), DT);
  addHitStop(stop, 0.05);
  let game = 0;
  let real = 0;
  for (let i = 0; i < 6; i++) {
    game += hitStopDt(stop, DT);
    real += DT;
  }
  assert.ok(Math.abs(game - (real - 0.05 + 0.05 * HITSTOP_SCALE)) < 1e-9);
  assert.equal(hitStopDt(stop, DT), DT);
  // A longer one already running is not shortened; nothing freezes the game for long.
  addHitStop(stop, 0.1);
  addHitStop(stop, 0.03);
  assert.ok(Math.abs(stop.left - 0.1) < 1e-12);
  addHitStop(stop, 5);
  assert.ok(stop.left <= 0.14);
});

test('camera shake: bounded, the same at any frame rate, and gone within a second', () => {
  const shake = createShake();
  const out = [0, 0, 0];
  assert.deepEqual(stepShake(shake, DT, out), [0, 0, 0]);
  addTrauma(shake, 0.6);
  addTrauma(shake, 9);
  assert.equal(shake.trauma, 1);
  // The same knock sampled twice as often passes through the same offsets.
  const fine = createShake();
  addTrauma(fine, 1);
  const fineOut = [0, 0, 0];
  let max = 0;
  let frames = 0;
  while (shake.trauma > 0 && frames++ < 600) {
    stepShake(shake, DT, out);
    stepShake(fine, DT / 2, fineOut);
    stepShake(fine, DT / 2, fineOut);
    max = Math.max(max, Math.hypot(...out));
    assert.ok(Math.hypot(out[0] - fineOut[0], out[1] - fineOut[1], out[2] - fineOut[2]) < 1e-9);
  }
  assert.ok(frames * DT < 1 / SHAKE.decay + 0.05);
  assert.ok(max > 0.03 && max <= SHAKE.maxOffset * Math.sqrt(3) + 1e-9);
  assert.deepEqual(stepShake(shake, DT, out), [0, 0, 0]);
});

test('the attack has a key as well as the mouse', () => {
  assert.equal(ACTION_KEYS.KeyJ, 'attack');
});

test('the moves against the real asset: each is a window of a clip in which the striking limb drives forward', async () => {
  const { engine, scene } = await createTestScene();
  const { HERO_ASSET, createHero, startHeroClip, updateHero } = await import('../src/hero.js');
  const hero = await createHero(scene, new Uint8Array(fs.readFileSync(new URL(`../${HERO_ASSET}`, import.meta.url))));
  const at = { mode: 'clip', x: 0, y: 0, z: 0, yaw: 0 };
  for (const [id, move] of Object.entries(MOVES)) {
    const index = hero.clips.findIndex((c) => c.name.includes(move.clip));
    assert.ok(index >= 0, `${id}: no clip named ${move.clip}`);
    assert.ok(move.from >= 0 && move.from < move.hit && move.hit < move.to && move.to <= hero.clips[index].duration);
    assert.ok(startHeroClip(hero, index, { at: move.from, speed: move.speed, blend: 0.01 }));
    assert.equal(hero.animator.speed, move.speed);
    const limb = hero.joints[move.limb];
    const z0 = limb.transform.getWorldPosition()[2];
    let t = 0;
    let zHit = 0;
    let zMax = -Infinity;
    while (t < durationOf(move)) {
      engine.update(DT);
      updateHero(hero, DT, at);
      t += DT;
      const z = limb.transform.getWorldPosition()[2];
      zMax = Math.max(zMax, z);
      if (Math.abs(t - windupOf(move)) <= DT / 2) zHit = z;
    }
    assert.ok(Math.abs(hero.animator.currentTime - move.to) < 0.05, `${id}: the clip ran at the move's speed`);
    // A ranged move is only the letting go (the draw is the held button): nothing is driven forward.
    if (move.ranged) {
      assert.ok(windupOf(move) < DT, `${id}: the pellet leaves on the frame the button is let go`);
      continue;
    }
    assert.ok(zHit > z0 + 0.12, `${id}: the limb has driven ${(zHit - z0).toFixed(2)} m forward when the blow lands`);
    assert.ok(zHit > zMax - 0.06, `${id}: the blow lands at full reach (${zHit.toFixed(2)} of ${zMax.toFixed(2)})`);
  }
  // Starting a whole clip afterwards (the show-a-move key) plays at normal speed again.
  startHeroClip(hero, 0);
  assert.equal(hero.animator.speed, 1);
  assert.equal(hero.animator.currentTime, 0);
});

test('a struck cone in a real scene: lies on its side on the ground, is stopped by straight, slanted and round walls, lands on a low platform', async () => {
  const { engine, scene } = await createTestScene();
  const { createTargets } = await import('../src/targets.js');
  const { createCollisionWorld } = await import('../src/logic/collision.js');
  const { standHeight } = await import('../src/logic/layout.js');
  const { evaluateBoxRestHeight3D } = await import('@holtjs/stage/entity');
  const side = 0.18; // half the width of its base
  // Each wall stands 3 m east of the first cone's spot (x = -4.9, z = 12.6).
  const walls = {
    none: [],
    straight: [{ kind: 'box', x: -0.9, z: 12.6, hx: 1, hz: 6, yaw: 0, top: 9 }],
    slanted: [{ kind: 'box', x: -0.4, z: 12.6, hx: 1, hz: 6, yaw: 0.4, top: 9 }],
    round: [{ kind: 'circle', x: -0.9, z: 12.6, r: 1, top: 9 }],
    platform: [{ kind: 'box', x: -0.4, z: 12.6, hx: 3.5, hz: 6, yaw: 0, top: 0.3 }],
  };
  const far = {};
  for (const [name, colliders] of Object.entries(walls)) {
    const targets = createTargets(scene, createCollisionWorld(colliders));
    const cone = targets.list.find((t) => t.kind === 'cone');
    assert.ok(Math.abs(cone.x + 4.9) < 1e-9, 'the cone stands where it was put');
    targets.hit(cone, 1, 0, 3, null);
    let reach = -Infinity;
    for (let i = 0; i < 60 * 6; i++) {
      engine.update(DT);
      targets.update(DT, { x: 50, z: 50 });
      reach = Math.max(reach, cone.x);
    }
    const p = cone.root.transform.position;
    assert.ok(cone.body.settled, `${name}: at rest`);
    assert.ok(Math.abs(evaluateBoxRestHeight3D(cone.root.transform.rotationQuaternion, cone.body.halfExtents) - side) < 1e-3, `${name}: on its side`);
    const floor = name === 'platform' ? 0.3 : standHeight(p[0], p[2]);
    assert.ok(Math.abs(p[1] - floor - side) < 2e-3, `${name}: lies on what is under it (${p[1] - floor} m up)`);
    assert.ok(Math.abs(cone.y - floor) < 2e-3, `${name}: its lowest point is the floor`);
    far[name] = reach;
    for (const t of targets.list) t.root.destroy();
  }
  assert.ok(far.none > -1.5, `in the open it flies ${far.none + 4.9} m`);
  for (const name of ['straight', 'round']) assert.ok(far[name] < -1.9 - 0.16 + 0.03, `${name}: stopped at the wall (${far[name]})`);
  assert.ok(far.slanted < far.none - 0.5, `slanted: stopped (${far.slanted})`);
  assert.ok(far.platform > -3.5, `onto the platform (${far.platform})`);
  // The town's west edge is a wall to it too: struck towards it from a metre away, it stays inside.
  const { WORLD } = await import('../src/logic/layout.js');
  const targets = createTargets(scene, createCollisionWorld([]));
  const cone = targets.list.find((t) => t.kind === 'cone');
  cone.x = -WORLD.half + 1;
  cone.root.transform.setPosition(cone.x, standHeight(cone.x, cone.z) + 0.31, cone.z);
  targets.hit(cone, -1, 0, 3, null);
  let west = Infinity;
  for (let i = 0; i < 60 * 6; i++) {
    engine.update(DT);
    targets.update(DT, { x: 50, z: 50 });
    west = Math.min(west, cone.x);
  }
  assert.ok(cone.body.settled, 'edge: at rest');
  assert.ok(west < -WORLD.half + 0.5 && west > -WORLD.half + 0.16 - 1e-6, `edge: turned back at the edge (${west})`);
  for (const t of targets.list) t.root.destroy();
});
