import test from 'node:test';
import assert from 'node:assert/strict';
import { keysToStick, shapeStick, mergeSticks, stickToWorld, angleDelta, turnToward } from '../src/logic/input.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('WASD and arrows map to the same stick', () => {
  assert.deepEqual(keysToStick(new Set(['KeyW'])), keysToStick(new Set(['ArrowUp'])));
  assert.deepEqual(keysToStick(new Set(['KeyW'])), { x: 0, y: 1 });
  assert.deepEqual(keysToStick(new Set(['KeyA', 'KeyD'])), { x: 0, y: 0 });
});

test('diagonals are normalised', () => {
  const s = keysToStick(new Set(['KeyW', 'KeyD']));
  near(Math.hypot(s.x, s.y), 1);
});

test('dead zone', () => {
  assert.deepEqual(shapeStick(0.05, 0.05), { x: 0, y: 0 });
  const s = shapeStick(1, 0);
  near(s.x, 1);
});

test('mergeSticks prefers the stronger source', () => {
  assert.deepEqual(mergeSticks({ x: 0, y: 0 }, { x: 0.5, y: 0 }), { x: 0.5, y: 0 });
});

test('stick forward follows camera yaw', () => {
  const a = stickToWorld({ x: 0, y: 1 }, 0);
  near(a.x, 0);
  near(a.z, 1);
  const b = stickToWorld({ x: 0, y: 1 }, Math.PI / 2);
  near(b.x, 1);
  near(b.z, 0);
});

test('stick right is the camera right-hand side', () => {
  // Looking along +Z with +Y up, right-hand side is -X.
  const r = stickToWorld({ x: 1, y: 0 }, 0);
  near(r.x, -1);
  near(r.z, 0);
});

test('angleDelta wraps', () => {
  near(angleDelta(3, -3), 2 * Math.PI - 6);
  near(angleDelta(0, Math.PI / 2), Math.PI / 2);
});

test('turnToward is rate limited and lands exactly', () => {
  near(turnToward(0, 1, 0.25), 0.25);
  near(turnToward(0.9, 1, 0.25), 1);
  near(turnToward(0, -1, 0.25), -0.25);
});

test('Space is the handbrake in a car', async () => {
  const { keysToHandbrake } = await import('../src/logic/input.js');
  assert.equal(keysToHandbrake(new Set(['Space', 'KeyW'])), 1);
  assert.equal(keysToHandbrake(new Set(['KeyW'])), 0);
});
