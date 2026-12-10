// The hero rig against the real engine build and the real asset (no rendering).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTestScene } from './helpers/engine.mjs';
import { GAIT } from '../src/logic/gait.js';

const { engine, scene } = await createTestScene();
const { HERO_ASSET, HERO_HEIGHT, createHero, startHeroClip, stopHeroClip, updateHero } = await import('../src/hero.js');
const { createBike, syncBikeVisual } = await import('../src/bike.js');
const { rotateVec3ByQuat3D } = await import('@holtjs/stage/entity');

const bytes = new Uint8Array(fs.readFileSync(new URL(`../${HERO_ASSET}`, import.meta.url)));
const hero = await createHero(scene, bytes);
const DT = 1 / 60;
const pos = (name) => hero.joints[name].transform.getWorldPosition();
const still = (x = 0, z = 0, yaw = 0) => ({ mode: 'foot', x, y: 0, z, yaw, distance: 0, dx: 0, dz: 0, turn: 0 });
const frame = (inp) => {
  engine.update(DT);
  updateHero(hero, DT, inp);
};
/** World direction of a joint's local axis. */
const axis = (name, v) => rotateVec3ByQuat3D(v, hero.joints[name].transform.getWorldRotationQuaternion());

test('asset: 18 joints, 12 combat clips, sized to the town', () => {
  assert.equal(hero.order.length, 18);
  assert.equal(hero.clips.length, 12);
  assert.ok(hero.clips.every((c) => c.duration > 1));
  assert.ok(hero.clips.at(-1).name.includes('SuperCombo'), 'the long reel is last in the cycle');
  assert.equal(hero.renderers.length, 7);
  assert.ok(hero.renderers.every((r) => r.castShadow && r.receiveShadow));
  assert.ok(Math.abs(hero.metrics.scale * 0.22 - HERO_HEIGHT) < 0.03, 'toy-sized model scaled to hero height');
  assert.ok(hero.metrics.legLength > 0.3 && hero.metrics.legLength < 0.4);
  assert.equal(hero.animator.isPlaying, false, 'no clip auto-plays');
});

test('idle: upright, feet planted under the hips, arms down without rolling the shoulders', () => {
  for (let i = 0; i < 40; i++) frame(still());
  assert.ok(pos('Head')[1] > 0.75 && pos('Hips')[1] > 0.38);
  for (const [foot, side] of [['Foot_L', 1], ['Foot_R', -1]]) {
    const p = pos(foot);
    assert.ok(Math.abs(p[0] - side * hero.metrics.hipX) < 0.005 && Math.abs(p[2]) < 0.005);
    assert.ok(Math.abs(p[1] - hero.metrics.ankleHeight) < 0.003);
  }
  assert.ok(Math.max(...hero.ik.foot, ...hero.ik.hand) < 1e-3);
  assert.ok(pos('Hand_L')[1] < pos('UpperArm_L')[1] - 0.2 && pos('Hand_R')[1] < pos('UpperArm_R')[1] - 0.2);
  // The elbow hinge axis (forearm local X) stays sideways: no quarter-turn twist from the IK.
  assert.ok(Math.abs(axis('UpperArm_L', [0, 0, 1])[2]) > 0.9 && Math.abs(axis('UpperArm_R', [0, 0, 1])[2]) > 0.9);
  // Breathing / weight shift: the pose is alive.
  const before = pos('Hips');
  for (let i = 0; i < 90; i++) frame(still());
  assert.ok(Math.hypot(pos('Hips')[0] - before[0], pos('Hips')[1] - before[1]) > 0.004);
  assert.ok(Math.abs(pos('Foot_L')[2]) < 0.005, 'while the feet stay put');
});

test('walk at top speed: a planted foot does not slide, knees bend forward, hips stay level', () => {
  let z = 0;
  const d = GAIT.topSpeed * DT;
  const planted = [null, null];
  let slip = 0;
  let stanceMiss = 0;
  let hipMin = 9;
  let hipMax = 0;
  let kneeBack = 0;
  let steps = 0;
  for (let f = 0; f < 300; f++) {
    z += d;
    frame({ mode: 'foot', x: 0, y: 0, z, yaw: 0, distance: d, dx: 0, dz: d, turn: 0 });
    if (f < 30) continue;
    hipMin = Math.min(hipMin, pos('Hips')[1]);
    hipMax = Math.max(hipMax, pos('Hips')[1]);
    ['Foot_L', 'Foot_R'].forEach((foot, i) => {
      const leg = hero.gait.legStates[i];
      const p = pos(foot);
      if (!leg.inStance) {
        if (planted[i]) steps++;
        planted[i] = null;
        return;
      }
      stanceMiss = Math.max(stanceMiss, hero.ik.foot[i]);
      if (planted[i]) slip = Math.max(slip, Math.hypot(p[0] - planted[i][0], p[2] - planted[i][2]));
      else planted[i] = p;
      const knee = pos(i ? 'Shin_R' : 'Shin_L');
      const hip = pos(i ? 'Thigh_R' : 'Thigh_L');
      // Knee in front of the hip-ankle line.
      const t = (knee[1] - p[1]) / (hip[1] - p[1]);
      kneeBack = Math.min(kneeBack, knee[2] - (p[2] + (hip[2] - p[2]) * t));
    });
  }
  assert.ok(steps >= 20, `took ${steps} steps`);
  assert.ok(slip < 0.004, `stance foot slid ${slip} m`);
  assert.ok(stanceMiss < 0.004, `stance foot missed its foothold by ${stanceMiss} m`);
  assert.ok(kneeBack > -0.005, 'no backward knees');
  assert.ok(hipMax - hipMin < 0.05, `hips bob ${hipMax - hipMin} m`);
  assert.ok(hipMin > hero.metrics.hipHeight * 0.75, 'a jog, not a squat');
  assert.ok(pos('Head')[1] > 0.7);
});

test('stopping: the feet come home within a second', () => {
  const z = pos('Hips')[2];
  let frames = 0;
  do {
    frame(still(0, hero.anchor.transform.position[2]));
    frames++;
  } while (!(hero.stride.held[0] && hero.stride.held[1]) && frames < 120);
  assert.ok(frames < 60);
  for (let i = 0; i < 20; i++) frame(still(0, hero.anchor.transform.position[2]));
  const home = hero.anchor.transform.position[2];
  assert.ok(Math.abs(pos('Foot_L')[2] - home) < 0.01 && Math.abs(pos('Foot_R')[2] - home) < 0.01);
  assert.ok(Math.abs(pos('Hips')[2] - z) < 0.2);
});

test('a teleport does not leave the feet behind', () => {
  frame(still(40, -30, 1.2));
  for (let i = 0; i < 20; i++) frame(still(40, -30, 1.2));
  assert.ok(pos('Hips')[1] > 0.38);
  assert.ok(Math.hypot(pos('Foot_L')[0] - 40, pos('Foot_L')[2] + 30) < 0.15);
});

test('riding: feet stay on the pedals and hands on the grips through the crank turn, steering and lean', () => {
  const bike = createBike(scene, { x: 12, z: -4, yaw: 0.7 });
  let footMiss = 0;
  let handMiss = 0;
  for (let f = 0; f < 240; f++) {
    bike.crankAngle += 0.11;
    bike.state.steerAngleRad = Math.sin(f * 0.05) * 0.5; // full lock both ways
    bike.state.forwardSpeed = 6;
    bike.state.yawRateRadPerSec = Math.sin(f * 0.03) * 0.5;
    syncBikeVisual(bike, DT, true);
    frame({ mode: 'bike', bike });
    if (f < 20) continue; // past the cross-fade from standing
    footMiss = Math.max(footMiss, ...hero.ik.foot);
    handMiss = Math.max(handMiss, ...hero.ik.hand);
    for (let i = 0; i < 2; i++) {
      const pedal = bike.pedals[i].transform.getWorldPosition();
      const foot = pos(i ? 'Foot_R' : 'Foot_L');
      assert.ok(Math.hypot(foot[0] - pedal[0], foot[1] - pedal[1], foot[2] - pedal[2]) < hero.metrics.ankleHeight + 0.01);
    }
  }
  assert.ok(footMiss < 0.005, `foot off the pedal by ${footMiss} m`);
  assert.ok(handMiss < 0.005, `hand off the grip by ${handMiss} m`);
  // Seated: hips at saddle height, head above the bars, trunk leaning forward.
  const b = bike.root.transform.position;
  assert.ok(pos('Hips')[1] - b[1] > 0.4 && pos('Hips')[1] - b[1] < 0.6);
  assert.ok(pos('Head')[1] > bike.grips[0].transform.getWorldPosition()[1] + 0.1);
  bike.root.destroy?.();
  bike.marker.destroy?.();
});

test('show a move: the clip takes over the skeleton, then the hero stands again', () => {
  for (let i = 0; i < 30; i++) frame(still());
  const idleHand = pos('Hand_L');
  assert.equal(startHeroClip(hero, 0), true);
  assert.equal(hero.animator.isPlaying, true);
  assert.equal(hero.animator.activeClip.name, hero.clips[0].name);
  let moved = 0;
  for (let i = 0; i < 120; i++) {
    frame({ mode: 'clip', x: 0, y: 0, z: 0, yaw: 0 });
    const h = pos('Hand_L');
    moved = Math.max(moved, Math.hypot(h[0] - idleHand[0], h[1] - idleHand[1], h[2] - idleHand[2]));
  }
  assert.ok(moved > 0.25, 'the clip really moves the body');
  // Next clip from the middle of this one.
  assert.equal(startHeroClip(hero, 1), true);
  assert.equal(hero.animator.activeClip.name, hero.clips[1].name);
  stopHeroClip(hero);
  assert.equal(hero.animator.isPlaying, false);
  for (let i = 0; i < 40; i++) frame(still());
  const h = pos('Hand_L');
  assert.ok(Math.hypot(h[0] - idleHand[0], h[1] - idleHand[1], h[2] - idleHand[2]) < 0.06, 'back in the idle pose');
  assert.ok(Math.abs(pos('Foot_L')[1] - hero.metrics.ankleHeight) < 0.003);
  assert.equal(startHeroClip(hero, 99), false);
});
