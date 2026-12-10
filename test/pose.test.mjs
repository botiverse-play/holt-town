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
