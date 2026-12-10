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

test('Shift sprints on foot only while a direction is held, and descends in the helicopter', async () => {
  const { footInput, keysToFlight, flightInput, ACTION_KEYS } = await import('../src/logic/input.js');
  const none = { x: 0, y: 0 };
  const held = new Set(['KeyW', 'ShiftLeft']);
  // On foot: the stick is untouched, the sprint flag is set.
  assert.deepEqual(footInput(keysToStick(held), none, held), { stick: { x: 0, y: 1 }, sprint: true });
  assert.equal(footInput(keysToStick(new Set(['KeyW'])), none, new Set(['KeyW'])).sprint, false);
  assert.equal(footInput(none, none, new Set(['ShiftRight'])).sprint, false, 'standing still is not a sprint');
  assert.equal(footInput(keysToStick(new Set(['KeyA', 'ShiftRight'])), none, new Set(['KeyA', 'ShiftRight'])).sprint, true);
  // In the helicopter the same keys mean what they always meant: Shift down, Space up, no sprint anywhere.
  assert.deepEqual(keysToFlight(held), { climb: -1, bank: 0 });
  assert.deepEqual(keysToFlight(new Set(['Space'])), { climb: 1, bank: 0 });
  const pilot = flightInput(keysToStick(held), keysToFlight(held));
  assert.deepEqual(pilot, { climb: -1, forward: 1, turn: 0, bank: 0 });
  // Space is also the jump press; the game ignores it unless on foot.
  assert.equal(ACTION_KEYS.Space, 'jump');
});

test('touch: the outer ring of the stick sprints, and its edge is full walking speed', async () => {
  const { footInput, SPRINT_RING } = await import('../src/logic/input.js');
  const none = { x: 0, y: 0 };
  const keys = new Set();
  const at = (len) => footInput(none, { x: 0, y: len }, keys);
  assert.equal(SPRINT_RING, 0.9);
  assert.equal(at(0.95).sprint, true);
  assert.equal(at(1).sprint, true);
  assert.equal(at(0.9).sprint, false);
  assert.equal(at(0.5).sprint, false);
  near(at(0.9).stick.y, 1);
  near(at(1).stick.y, 1);
  near(at(0.45).stick.y, 0.5);
  // Direction is kept.
  const d = footInput(none, { x: 0.6, y: 0.8 }, keys);
  near(d.stick.x, 0.6);
  near(d.stick.y, 0.8);
  assert.equal(d.sprint, true);
  // Shift does nothing to a touch stick, and the keyboard wins when pushed harder.
  assert.equal(footInput(none, { x: 0, y: 0.5 }, new Set(['ShiftLeft'])).sprint, false);
  assert.deepEqual(footInput({ x: 0, y: 1 }, { x: 0.3, y: 0 }, keys), { stick: { x: 0, y: 1 }, sprint: false });
});
