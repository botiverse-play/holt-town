import test from 'node:test';
import assert from 'node:assert/strict';
import { actionAllowed, createAction, pressAction, tickAction } from '../src/logic/action.js';

const STILL = { onFoot: true, moving: false };
const DUR = [2, 3, 4];

test('only on foot and standing still', () => {
  assert.equal(actionAllowed(STILL), true);
  assert.equal(actionAllowed({ onFoot: true, moving: true }), false);
  assert.equal(actionAllowed({ onFoot: false, moving: false }), false);
  const a = createAction(3);
  assert.equal(pressAction(a, { onFoot: true, moving: true }, DUR), -1);
  assert.equal(pressAction(a, { onFoot: false, moving: false }, DUR), -1);
  assert.equal(a.playing, -1);
  assert.equal(a.next, 0, 'a refused press does not use up a clip');
});

test('plays a clip to its end, then returns to idle', () => {
  const a = createAction(3);
  assert.equal(pressAction(a, STILL, DUR), 0);
  assert.equal(a.playing, 0);
  assert.equal(tickAction(a, 1.9, STILL), null);
  assert.equal(a.playing, 0);
  assert.equal(tickAction(a, 0.2, STILL), 'ended');
  assert.equal(a.playing, -1);
  assert.equal(tickAction(a, 1, STILL), null);
});

test('repeated presses cycle through every clip and wrap around', () => {
  const a = createAction(3);
  const seen = [];
  for (let i = 0; i < 7; i++) {
    seen.push(pressAction(a, STILL, DUR));
    while (tickAction(a, 0.5, STILL) !== 'ended');
  }
  assert.deepEqual(seen, [0, 1, 2, 0, 1, 2, 0]);
});

test('pressing during a clip jumps to the next one from its start', () => {
  const a = createAction(3);
  pressAction(a, STILL, DUR);
  tickAction(a, 1, STILL);
  assert.equal(pressAction(a, STILL, DUR), 1);
  assert.equal(a.time, 0);
  assert.equal(a.duration, 3);
});

test('movement input cancels', () => {
  const a = createAction(3);
  pressAction(a, STILL, DUR);
  tickAction(a, 0.5, STILL);
  assert.equal(tickAction(a, 0.016, { onFoot: true, moving: true }), 'cancelled');
  assert.equal(a.playing, -1);
  // The next press carries on with the following clip.
  assert.equal(pressAction(a, STILL, DUR), 1);
});

test('getting on the bicycle cancels', () => {
  const a = createAction(3);
  pressAction(a, STILL, DUR);
  assert.equal(tickAction(a, 0.016, { onFoot: false, moving: false }), 'cancelled');
});

test('no clips, no action', () => {
  const a = createAction(0);
  assert.equal(pressAction(a, STILL, []), -1);
});
