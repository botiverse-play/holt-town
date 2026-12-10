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

// --- several operable things ---------------------------------------------------------------

import { availableTarget, currentThing, exitSpot, leaveBlock, nearestThing, KINDS } from '../src/logic/mount.js';

const things = () => [
  { id: 'bike', kind: 'bike', x: 0, z: 0, yaw: 0, speed: 0 },
  { id: 'car-a', kind: 'car', x: 10, z: 0, yaw: 0, speed: 0 },
  { id: 'car-b', kind: 'car', x: 20, z: 0, yaw: 0, speed: 0 },
  { id: 'heli', kind: 'heli', x: 40, z: 0, yaw: 0, speed: 0, grounded: true, landable: true },
];

test('the nearest thing in its own range is the one offered', () => {
  const list = things();
  assert.equal(nearestThing({ x: 1, z: 0 }, list).id, 'bike');
  assert.equal(nearestThing({ x: 8, z: 0 }, list).id, 'car-a');
  assert.equal(nearestThing({ x: 5, z: 0 }, list), null, 'between the bike and the car, in range of neither');
  assert.equal(nearestThing({ x: 40 + KINDS.heli.range - 0.1, z: 0 }, list).id, 'heli');
  // A per-thing range overrides the kind default (the helicopter on its rooftop pad).
  list[3].range = 9;
  assert.equal(nearestThing({ x: 48, z: 0 }, list).id, 'heli');
});

test('one state machine: enter a car, drive, leave only when nearly stopped', () => {
  const s = createMountState();
  const list = things();
  const player = { x: 18.5, z: 1 };
  assert.deepEqual(availableTarget(s, player, list), { action: 'mount', thing: list[2] });
  assert.equal(pressMount(s, player, list), 'mount');
  assert.equal(s.mode, 'car');
  assert.equal(s.id, 'car-b');
  assert.equal(currentThing(s, list).id, 'car-b');
  tickMount(s, 1);
  list[2].speed = 9;
  assert.equal(leaveBlock(list[2]), 'fast');
  assert.equal(pressMount(s, player, list), null);
  assert.equal(s.mode, 'car');
  list[2].speed = -1; // rolling back slowly
  assert.equal(pressMount(s, player, list), 'dismount');
  assert.equal(s.mode, 'foot');
  assert.equal(s.id, null);
  assert.equal(currentThing(s, list), null);
});

test('being near another thing while operating one does not switch to it', () => {
  const s = createMountState();
  const list = things();
  pressMount(s, { x: 0.5, z: 0 }, list);
  assert.equal(s.mode, 'bike');
  tickMount(s, 1);
  list[0].x = 10; // ridden up to the car
  assert.deepEqual(availableTarget(s, { x: 10, z: 0 }, list), { action: 'dismount', thing: list[0] });
});

test('the helicopter can only be left landed, on something landable, and at rest', () => {
  const s = createMountState();
  const list = things();
  const heli = list[3];
  const player = { x: 38, z: 0 };
  assert.equal(pressMount(s, player, list), 'mount');
  assert.equal(s.mode, 'heli');
  tickMount(s, 1);
  Object.assign(heli, { grounded: false, speed: 0 });
  assert.equal(leaveBlock(heli), 'airborne');
  assert.equal(availableAction(s, player, list), null);
  Object.assign(heli, { grounded: true, landable: false });
  assert.equal(leaveBlock(heli), 'no-landing');
  Object.assign(heli, { landable: true, speed: 2 });
  assert.equal(leaveBlock(heli), 'fast', 'still sliding on its skids');
  assert.equal(pressMount(s, player, list), null);
  heli.speed = 0.1;
  assert.equal(leaveBlock(heli), null);
  assert.equal(pressMount(s, player, list), 'dismount');
});

test('exit spot walks outward until something is free', () => {
  const thing = { x: 0, z: 0, yaw: 0 };
  const side = exitSpot(thing, () => true, [1.7, 3]);
  assert.ok(Math.abs(Math.hypot(side.x, side.z) - 1.7) < 1e-9);
  // A rooftop: nothing within 5 m is free.
  const far = exitSpot(thing, (x, z) => Math.hypot(x, z) > 5, [3, 4.5, 6, 7.5]);
  assert.ok(Math.hypot(far.x, far.z) > 5 && Math.hypot(far.x, far.z) < 8.5);
  assert.equal(exitSpot(thing, () => false, [1, 2]), null);
});
