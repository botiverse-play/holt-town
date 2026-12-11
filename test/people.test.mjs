// Everyone on foot is one kind of body: what a pedestrian's wish becomes as input to the body the hero
// also has, two bodies meeting, and someone finding their own way round what holds them up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOT, createFootBody, stepFoot } from '../src/logic/foot.js';
import { PATIENCE, createPatience, detourWish, inPathOf, stepApart, tickPatience, wishToInput } from '../src/logic/people.js';

const DT = 1 / 60;

test('a wish to go somewhere at a pace is the stick pushed part of the way; faster than a walk it is a sprint', () => {
  const stroll = wishToInput(0.9, -1.2);
  assert.equal(stroll.sprint, false);
  assert.ok(Math.abs(Math.hypot(stroll.move.x, stroll.move.z) * FOOT.walkSpeed - 1.5) < 1e-9);
  // Through the same step the hero takes, the body covers that ground.
  const b = createFootBody(0, 0, 0);
  for (let i = 0; i < 60; i++) stepFoot(b, DT, wishToInput(0.9, -1.2), { near: () => [], groundAt: () => 0 });
  assert.ok(Math.abs(b.x - 0.9) < 1e-6 && Math.abs(b.z + 1.2) < 1e-6, `${b.x}, ${b.z}`);
  const hurry = wishToInput(5, 0);
  assert.equal(hurry.sprint, true);
  assert.ok(Math.abs(hurry.move.x - 1) < 1e-9 && hurry.move.z === 0);
  const still = wishToInput(0, 0);
  assert.deepEqual([still.move.x, still.move.z, still.sprint, still.jump], [0, 0, false, false]);
});

test('two bodies that have walked into each other step back out, each as far as the other', () => {
  const a = { x: 0, z: 0 };
  const b = { x: 0.4, z: 0 };
  assert.equal(stepApart(a, b, 0.66), true);
  assert.ok(Math.abs(b.x - a.x - 0.66) < 1e-9, 'just touching now');
  assert.ok(Math.abs(a.x + 0.13) < 1e-9 && Math.abs(b.x - 0.53) < 1e-9, 'half the way each');
  assert.equal(stepApart(a, b, 0.66), false, 'and left alone after');
  // Someone who does not give way (on a bicycle): the other goes all of it.
  const rider = { x: 0, z: 0 };
  const walker = { x: 0, z: 0.3 };
  stepApart(rider, walker, 0.66, 0);
  assert.deepEqual([rider.x, rider.z], [0, 0]);
  assert.ok(Math.abs(walker.z - 0.66) < 1e-9);
  // Exactly on top of each other they still come apart, the same way every time.
  const c = { x: 2, z: 2 };
  const d = { x: 2, z: 2 };
  stepApart(c, d, 0.6);
  assert.ok(Math.abs(Math.hypot(d.x - c.x, d.z - c.z) - 0.6) < 1e-9);
  assert.equal(stepApart({ x: 0, z: 0 }, { x: 1, z: 0 }, 0.66), false);
});

test('someone is in the way of a moving thing when it is in reach and coming at them, not when it is leaving', () => {
  assert.equal(inPathOf(0, 2, 0.3, 0, 0, 1, 0, 8, 0.12), true, 'dead ahead, within the look-ahead');
  assert.equal(inPathOf(0, 3, 0.3, 0, 0, 1, 0, 8, 0.12), false, 'too far yet');
  assert.equal(inPathOf(0, -1, 0.3, 0, 0, 1, 0, 8, 0.12), false, 'behind it');
  assert.equal(inPathOf(1.2, 0.1, 0.3, 0, 0, 1, 0, 8, 0.12), true, 'clipped by its side');
});

test('held up by something, a walker steps round it to one side, goes on past its end, then walks as before; held again, the other side', () => {
  const p = createPatience();
  let t = 0;
  const tick = (wanted, actual, forward = actual) => {
    t += DT;
    return tickPatience(p, DT, wanted, actual, forward).mode;
  };
  for (let i = 0; i < 300; i++) assert.equal(tick(1.3, 1.3), 'walk', 'walking freely');
  for (let i = 0; i < 300; i++) assert.equal(tick(0, 0), 'walk', 'standing because they mean to (a red light) is not being held up');
  // Held: nothing happens for a moment, then they step round.
  let frames = 0;
  while (tick(1.3, 0.05) === 'walk' && frames++ < 600);
  assert.ok(Math.abs(frames * DT - PATIENCE.wait) < 0.1, `after ${frames * DT} s`);
  assert.equal(p.side, 1);
  // Sliding along it: covering ground, but none of it forward.
  for (let i = 0; i < 90; i++) assert.equal(tick(1.3, 1.0, 0.05), 'round');
  // Its end: forward again.
  frames = 0;
  while (tick(1.3, 1.3, 0.95) === 'round' && frames++ < 600);
  assert.ok(frames * DT < 0.5);
  assert.equal(p.mode, 'past');
  frames = 0;
  while (tick(1.3, 1.3) === 'past' && frames++ < 600);
  assert.ok(Math.abs(frames * DT - PATIENCE.pastSec) < 0.1);
  assert.equal(p.mode, 'walk');
  // The next time they try the other side first; and a side with no way round is given up for the other.
  while (tick(1.3, 0) === 'walk');
  assert.equal(p.side, -1);
  frames = 0;
  while (p.side === -1 && frames++ < 600) tick(1.3, 0, 0);
  assert.ok(Math.abs(frames * DT - PATIENCE.wait) < 0.1, 'blocked on that side too: the other');
  assert.equal(p.mode, 'round');
  // A try does not go on for ever.
  frames = 0;
  while (tick(1.3, 0.8, 0.1) === 'round' && frames++ < 6000);
  assert.ok(frames * DT <= PATIENCE.trySec + 0.1);
});

test('the wish while getting round something: sideways and forward at their own pace, then straight on', () => {
  const p = createPatience();
  p.mode = 'round';
  p.side = 1;
  const right = detourWish(p, 0, 1, 1.3, [0, 0]);
  assert.ok(Math.abs(Math.hypot(right[0], right[1]) - 1.3) < 1e-9);
  assert.ok(right[0] > 0.5 && right[1] > 0.5, 'going north, their right is east');
  p.side = -1;
  assert.ok(detourWish(p, 0, 1, 1.3, [0, 0])[0] < -0.5);
  p.mode = 'past';
  assert.deepEqual(detourWish(p, 0, 1, 1.3, [0, 0]), [0, 1.3]);
});
