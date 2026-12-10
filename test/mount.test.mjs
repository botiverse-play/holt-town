import test from 'node:test';
import assert from 'node:assert/strict';
import { createMountState, availableAction, pressMount, tickMount, dismountSpot, MOUNT_RANGE } from '../src/logic/mount.js';

test('cannot mount from far away', () => {
  const s = createMountState();
  assert.equal(availableAction(s, { x: 0, z: 0 }, { x: MOUNT_RANGE + 1, z: 0 }), null);
  assert.equal(pressMount(s, { x: 0, z: 0 }, { x: 10, z: 0 }), null);
  assert.equal(s.mode, 'foot');
});

test('mount, cooldown, dismount', () => {
  const s = createMountState();
  const p = { x: 0, z: 0 };
  const b = { x: 1, z: 0 };
  assert.equal(pressMount(s, p, b), 'mount');
  assert.equal(s.mode, 'bike');
  assert.equal(pressMount(s, p, b), null, 'cooldown blocks double press');
  tickMount(s, 0.5);
  assert.equal(availableAction(s, p, b, 6), null, 'too fast to step off');
  assert.equal(pressMount(s, p, b, 0.5), 'dismount');
  assert.equal(s.mode, 'foot');
});

test('dismount spot avoids blocked side', () => {
  const bike = { x: 0, z: 0, yaw: 0 };
  const first = dismountSpot(bike, () => true);
  assert.ok(Math.abs(first.x - 0.9) < 1e-9 && Math.abs(first.z) < 1e-9);
  const second = dismountSpot(bike, (x) => x < 0);
  assert.ok(second.x < 0);
});
