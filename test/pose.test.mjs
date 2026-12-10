import test from 'node:test';
import assert from 'node:assert/strict';
import { ridingPose, standingPose } from '../src/logic/pose.js';
import { BIKE_FIT, pedalPosition } from '../src/logic/bikefit.js';

test('walking: arms swing against each other and against the same-side leg', () => {
  // Phase 0 = left foot down in front.
  const front = standingPose(0, 0, 1, 1, 0);
  assert.ok(front.armR.dir[2] > 0.3, 'right arm forward with the left foot');
  assert.ok(front.armL.dir[2] < -0.3, 'left arm back');
  const back = standingPose(0, 0.5, 1, 1, 0);
  assert.ok(back.armL.dir[2] > 0.3 && back.armR.dir[2] < -0.3);
  // Pelvis turns the leading hip forward, the chest counter-turns.
  assert.ok(front.hips.yaw < 0 && front.chest.yaw > 0);
  assert.ok(back.hips.yaw > 0 && back.chest.yaw < 0);
});

test('walking leans into it and swings more at speed', () => {
  const slow = standingPose(0, 0, 1, 0.2, 0);
  const fast = standingPose(0, 0, 1, 1, 0);
  assert.ok(fast.hips.pitch > slow.hips.pitch && slow.hips.pitch > 0);
  assert.ok(fast.armR.dir[2] > slow.armR.dir[2]);
  assert.ok(fast.armR.straight < slow.armR.straight, 'elbows bend at a run');
});

test('idle: breathing and weight shift are small, periodic, and leave the arms by the sides', () => {
  let minX = 1;
  let maxX = -1;
  for (let t = 0; t < 20; t += 0.05) {
    const p = standingPose(t, 0.3, 0, 0, 0.5 + 0.5 * Math.sin(t));
    minX = Math.min(minX, p.hips.dx);
    maxX = Math.max(maxX, p.hips.dx);
    assert.ok(Math.abs(p.hips.dx) <= 0.031 && Math.abs(p.hips.dy) <= 0.005);
    assert.equal(p.hips.pitch, 0);
    assert.ok(Math.abs(p.armL.dir[2]) < 0.05 && Math.abs(p.armR.dir[2]) < 0.05);
    assert.ok(p.armL.dir[0] > 0 && p.armR.dir[0] < 0 && p.armL.dir[1] < 0, 'arms hang, slightly off the body');
  }
  assert.ok(maxX > 0.025 && minX < -0.025, 'the weight really moves from foot to foot');
  const out = standingPose(1, 0.3, 0, 0, 1);
  const inn = standingPose(1, 0.3, 0, 0, 0);
  assert.notEqual(out.chest.pitch, inn.chest.pitch);
});

test('idle ignores the stride phase', () => {
  assert.equal(JSON.stringify(standingPose(3, 0.1, 0, 0, 0.4)), JSON.stringify(standingPose(3, 0.7, 0, 0, 0.4)));
});

test('riding: hips on the saddle, trunk leaning to the bars, head up', () => {
  const p = ridingPose(0, 1, 0.5, 0.5, BIKE_FIT.hip);
  assert.equal(p.hips.dy, BIKE_FIT.hip.y);
  assert.equal(p.hips.dz, BIKE_FIT.hip.z);
  assert.ok(p.hips.pitch + p.spine.pitch + p.chest.pitch > 0.4);
  assert.ok(p.neck.pitch + p.head.pitch < -0.3, 'looks ahead, not at the front wheel');
  const turned = ridingPose(0, 1, 0.5, 0.5, BIKE_FIT.hip, 0.4);
  assert.ok(turned.chest.yaw > 0 && turned.spine.yaw > 0, 'shoulders follow the bars');
});

test('pedals are half a turn apart and the top one travels forward', () => {
  const { bottomBracket: bb, crankRadius: r } = BIKE_FIT;
  for (let a = 0; a < 7; a += 0.3) {
    const l = pedalPosition(1, a);
    const rgt = pedalPosition(-1, a);
    assert.ok(Math.abs((l.y + rgt.y) / 2 - bb.y) < 1e-12 && Math.abs((l.z + rgt.z) / 2 - bb.z) < 1e-12);
    assert.ok(Math.abs(Math.hypot(l.y - bb.y, l.z - bb.z) - r) < 1e-12);
    assert.ok(l.x > 0 && rgt.x < 0);
    assert.ok(Math.min(l.y, rgt.y) > 0.08, 'pedals clear the ground');
  }
  assert.ok(pedalPosition(1, 0.1).z > pedalPosition(1, 0).z, 'left pedal at the top moves forward');
});

test('the bicycle is the size the tuning says', () => {
  assert.ok(BIKE_FIT.saddle.y < BIKE_FIT.hip.y && BIKE_FIT.grip.y > BIKE_FIT.saddle.y);
  assert.ok(BIKE_FIT.frontZ - BIKE_FIT.wheelRadius > BIKE_FIT.bottomBracket.z + BIKE_FIT.crankRadius, 'front wheel clears the pedals');
});

test('sprinting leans further, swings the arms wider on bent elbows, and is the walk when not sprinting', async () => {
  const { standingPose } = await import('../src/logic/pose.js');
  for (const phase of [0, 0.2, 0.5, 0.8]) {
    const jog = standingPose(1, phase, 1, 1, 0.5);
    const run = standingPose(1, phase, 1, 1, 0.5, 1);
    assert.deepEqual(standingPose(1, phase, 1, 1, 0.5, 0), jog);
    assert.ok(run.hips.pitch > jog.hips.pitch + 0.08 && run.hips.pitch < 0.4, 'more forward lean, not a dive');
    assert.ok(run.hips.pitch + run.spine.pitch + run.neck.pitch + run.head.pitch < run.hips.pitch, 'the head stays up');
    assert.ok(Math.abs(run.armL.dir[2] - 0.04) >= Math.abs(jog.armL.dir[2] - 0.04));
    assert.ok(run.armL.straight < jog.armL.straight && run.armL.straight > 0.5);
    assert.ok(Math.sign(run.armL.dir[2] - 0.04) === Math.sign(jog.armL.dir[2] - 0.04) || Math.abs(jog.armL.dir[2] - 0.04) < 1e-9);
  }
  const reach = (p) => Math.abs(p.armL.dir[2] - 0.04);
  assert.ok(reach(standingPose(1, 0, 1, 1, 0.5, 1)) > reach(standingPose(1, 0, 1, 1, 0.5)) * 1.3);
  // Standing still, the sprint blend changes nothing.
  assert.deepEqual(standingPose(2, 0.3, 0, 0, 0.5, 1), standingPose(2, 0.3, 0, 0, 0.5, 0));
});

test('jump pose: extend on the way up, tuck over the top, reach for the ground before landing', async () => {
  const { airPose, crouchDrop } = await import('../src/logic/pose.js');
  const off = airPose(0, 1, 0.05); // just left the ground
  const apex = airPose(0, 0, 1.7);
  const falling = airPose(0, -0.6, 1.0);
  const landing = airPose(0, -1, 0.05);
  // Legs.
  assert.equal(off.tuck, 0);
  assert.deepEqual(off.feet.lift, [0, 0]);
  assert.ok(apex.tuck > 0.95 && apex.feet.lift[0] > 0.4 && apex.feet.lift[1] > 0.25, 'knees drawn up at the top');
  assert.ok(apex.feet.lift[0] !== apex.feet.lift[1], 'not a symmetric doll');
  assert.ok(falling.tuck > 0.95, 'still tucked while there is air underneath');
  assert.ok(landing.tuck < 0.05 && landing.feet.lift[0] < 0.03, 'legs down again to meet the ground');
  // The tuck comes and goes without a jump in it.
  let last = 0;
  for (let rise = 1; rise >= 0; rise -= 0.02) {
    const t = airPose(0, rise, 1).tuck;
    assert.ok(t >= last - 1e-9 && t - last < 0.08);
    last = t;
  }
  for (let c = 0.6, prev = airPose(0, -0.8, 0.6).tuck; c >= 0; c -= 0.02) {
    const t = airPose(0, -0.8, c).tuck;
    assert.ok(t <= prev + 1e-9 && prev - t < 0.12);
    prev = t;
  }
  // Arms: up with the push, out to the sides at the top; mirrored.
  assert.ok(off.armL.dir[1] > 0.5 && apex.armL.dir[1] < 0 && apex.armL.dir[0] > off.armL.dir[0] + 0.5);
  for (const p of [off, apex, landing]) assert.equal(p.armL.dir[0], -p.armR.dir[0]);
  // Every number is finite and small enough to be a pose.
  for (const p of [off, apex, falling, landing]) {
    for (const part of [p.hips, p.spine, p.chest, p.neck, p.head]) {
      for (const k of ['pitch', 'yaw', 'roll']) assert.ok(Math.abs(part[k]) < 0.5);
    }
  }
  // The crouch before and after: nothing at rest, under a third of the leg at most.
  assert.equal(crouchDrop(0), 0);
  assert.ok(crouchDrop(1) > 0.2 && crouchDrop(1) <= 0.33 && crouchDrop(0.5) > 0 && crouchDrop(0.5) < crouchDrop(1));
});
