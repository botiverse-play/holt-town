// Someone on foot meeting something loose, through the logic layer: how fast it is pushed, when it is
// knocked away, what the feet see of it, and the body on foot being held back by it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, createFootBody, footWalls, stepFoot } from '../src/logic/foot.js';
import { PROP_KINDS } from '../src/logic/layout.js';
import { PUSH, fells, looseCollider, meet, pushPace } from '../src/logic/push.js';

const DT = 1 / 60;
const yawQuat = (yaw) => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];

test('a thing is pushed at a share of the walking pace that falls with its mass; too heavy and it does not move', () => {
  const walk = FOOT.walkSpeed;
  const masses = [2.5, 4, 9, 14, 24, 60];
  const paces = masses.map((m) => pushPace(m, walk));
  for (let i = 1; i < paces.length; i++) assert.ok(paces[i] < paces[i - 1], `${masses[i]} kg slower than ${masses[i - 1]} kg`);
  assert.ok(paces[0] > walk * 0.8 && paces[0] < walk, `a cone hardly slows a walker: ${paces[0]}`);
  assert.ok(paces[3] > 1.5 && paces[3] < 2.6, `a crate is pushed at a slow walk: ${paces[3]}`);
  assert.ok(paces[5] > 0.5 && paces[5] < 1.2, `something as heavy as the walker barely moves: ${paces[5]}`);
  assert.equal(pushPace(PUSH.maxMass + 1, walk), 0);
  assert.equal(pushPace(Infinity, walk), 0);
  assert.equal(pushPace(14, PUSH.minClosing / 2), 0, 'leaning on it is not pushing');
  // Every kind of prop in the layout can be pushed.
  for (const [kind, k] of Object.entries(PROP_KINDS)) assert.ok(pushPace(k.mass, walk) > 1.5, kind);
});

test('at a walk it is pushed, at a run it is knocked away and the runner is checked', () => {
  const walk = { ...meet(14, FOOT.walkSpeed) };
  assert.equal(walk.kind, 'push');
  assert.equal(walk.speed, pushPace(14, FOOT.walkSpeed));
  assert.equal(walk.keep, 1);
  const run = { ...meet(14, FOOT.sprintSpeed) };
  assert.equal(run.kind, 'kick');
  assert.ok(run.speed > FOOT.sprintSpeed && run.speed < FOOT.sprintSpeed * 1.3, `it leaves faster than the runner came: ${run.speed}`);
  assert.ok(run.lift > 0.5 && run.lift <= PUSH.maxLift);
  assert.ok(run.keep > 0.6 && run.keep < 0.9, `a crate takes some of the pace: ${run.keep}`);
  const cone = { ...meet(2.5, FOOT.sprintSpeed) };
  assert.ok(cone.speed > run.speed && cone.lift >= run.lift && cone.keep > 0.93, 'a cone flies further and costs nothing');
  // Momentum is not made: what the thing gains is no more than the runner had.
  assert.ok(14 * run.speed <= PUSH.body * FOOT.sprintSpeed);
  assert.ok(PUSH.kickSpeed > FOOT.walkSpeed && PUSH.kickSpeed < FOOT.sprintSpeed, 'between a walk and a sprint');
  assert.equal(meet(PUSH.maxMass * 2, FOOT.sprintSpeed).kind, 'none');
  assert.equal(meet(14, 0.05).kind, 'none');
  assert.equal(meet(14, FOOT.walkSpeed, false).kind, 'none', 'in the air nothing is pushed');
});

test('a crate thrown at someone knocks them down; a cone or a slow crate does not', () => {
  assert.equal(fells(14, 6), true);
  assert.equal(fells(24, 4.2), true);
  assert.equal(fells(14, 3), false, 'too slow');
  assert.equal(fells(2.5, 12), false, 'too light');
  assert.equal(fells(4, 9), false);
});

test('what the feet see of a loose box: its own outline while it stands, a circle when it lies, and the heights it spans', () => {
  const half = [0.27, 0.4, 0.2];
  const up = looseCollider([3, 0.4, -2], yawQuat(0.6), half);
  assert.equal(up.kind, 'box');
  assert.ok(Math.abs(up.yaw - 0.6) < 1e-9 && up.hx === 0.27 && up.hz === 0.2);
  assert.ok(Math.abs(up.top - 0.8) < 1e-9 && Math.abs(up.bottom) < 1e-9);
  assert.deepEqual([up.x, up.z], [3, -2]);
  // On its side (turned a quarter about the x axis): its height lies along z now.
  const s = Math.SQRT1_2;
  const lying = looseCollider([3, 0.2, -2], [s, 0, 0, s], half, {});
  assert.equal(lying.kind, 'circle');
  assert.ok(Math.abs(lying.r - 0.4) < 1e-9, `as far as it reaches: ${lying.r}`);
  assert.ok(Math.abs(lying.top - 0.4) < 1e-9 && Math.abs(lying.bottom) < 1e-9);
  // The same object is written again, and keeps what else is on it.
  const kept = { loose: 'me' };
  assert.equal(looseCollider([0, 1, 0], yawQuat(0), half, kept), kept);
  assert.equal(kept.loose, 'me');
  // Leaning a little it is still its own outline.
  const lean = 0.2;
  assert.equal(looseCollider([0, 0.4, 0], [Math.sin(lean / 2), 0, 0, Math.cos(lean / 2)], half).kind, 'box');
});

/** A crate that gives way as the game's would: driven at the pace `meet` says, when walked into. */
function yard(mass, wallZ = Infinity) {
  const half = [0.32, 0.32, 0.32];
  const thing = { mass, half, z: 2, v: 0, collider: {} };
  const outline = () => Object.assign(looseCollider([0, 0.32, thing.z], yawQuat(0), half, thing.collider), { loose: thing });
  outline();
  const env = { near: () => [thing.collider], groundAt: () => 0 };
  const body = createFootBody(0, 0, 0);
  const frame = (input) => {
    const out = stepFoot(body, DT, input, env);
    thing.v = 0;
    for (const t of out.touched || []) {
      const m = meet(t.c.loose.mass, t.closing, body.grounded);
      if (m.kind !== 'none') thing.v = m.speed;
      assert.ok(t.nz < -0.99, 'the crate is ahead: it pushes the walker back');
    }
    thing.z = Math.min(wallZ - half[2], thing.z + thing.v * DT);
    outline();
    return out;
  };
  return { thing, body, frame };
}

test('walking into a crate: the walker is told what they walked into, and covers the ground the crate does', () => {
  const north = { move: { x: 0, z: 1 } };
  const paces = {};
  for (const mass of [2.5, 14, 24]) {
    const { thing, body, frame } = yard(mass);
    let met = -1;
    for (let i = 0; i < 60; i++) if (frame(north).touched && met < 0) met = i;
    assert.ok(met > 10 && met < 30, `met after ${met} frames`);
    const z0 = body.z;
    const c0 = thing.z;
    for (let i = 0; i < 60; i++) {
      frame(north);
      assert.ok(thing.z - body.z >= 0.32 + FOOT.radius - 1e-6, 'never inside it');
    }
    paces[mass] = body.z - z0;
    assert.ok(Math.abs(body.z - z0 - (thing.z - c0)) < 1e-6, 'the walker goes as fast as the crate');
    assert.ok(Math.abs(paces[mass] - pushPace(mass, FOOT.walkSpeed)) < 0.02, `${mass} kg at ${paces[mass]} m/s`);
    assert.equal(body.y, 0, 'and stays on the ground');
  }
  assert.ok(paces[2.5] > paces[14] && paces[14] > paces[24]);
});

test('a crate against a wall stops the walker; one too heavy to move is a wall itself', () => {
  const north = { move: { x: 0, z: 1 } };
  const held = yard(14, 3);
  for (let i = 0; i < 180; i++) held.frame(north);
  assert.ok(Math.abs(held.thing.z - (3 - 0.32)) < 1e-9, 'the crate is at the wall, not in it');
  assert.ok(Math.abs(held.body.z - (held.thing.z - 0.32 - FOOT.radius)) < 1e-6, 'the walker against the crate');
  const heavy = yard(400);
  for (let i = 0; i < 120; i++) heavy.frame(north);
  assert.equal(heavy.thing.z, 2);
  assert.ok(Math.abs(heavy.body.z - (2 - 0.32 - FOOT.radius)) < 1e-6);
});

test('a crate can be jumped onto and stood on; one in the air above the head is not in the way', () => {
  const { thing, body, frame } = yard(14);
  body.z = 2 - 0.32 - FOOT.radius - 0.05;
  frame({ jump: true, move: { x: 0, z: 0 } });
  let top = 0;
  for (let i = 0; i < 70; i++) {
    frame({ move: { x: 0, z: body.grounded ? 0 : body.z < 1.9 ? 1 : -0.6 } });
    top = Math.max(top, body.y);
  }
  assert.ok(body.grounded && Math.abs(body.y - 0.64) < 1e-9, `standing on it: ${body.y}`);
  assert.equal(body.on, thing.collider);
  assert.ok(top < FOOT.jumpApex + 0.01, 'not thrown higher than the jump');
  assert.equal(thing.z, 2, 'standing on it does not move it');
  // The same crate flying past overhead.
  const flying = { ...looseCollider([0, 3, 0], yawQuat(0), thing.half), loose: thing };
  assert.equal(footWalls(0, [flying]).length, 0);
  assert.equal(footWalls(0, [{ ...flying, bottom: 1.2 }]).length, 1, 'at head height it is');
});
