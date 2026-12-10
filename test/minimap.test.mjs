import test from 'node:test';
import assert from 'node:assert/strict';
import { arrowRotation, clampToMap, createMapFrame } from '../src/logic/minimap.js';
import { DISTRICTS, WORLD } from '../src/logic/layout.js';

test('minimap: north is up, east is right, the sea is at the bottom', () => {
  const f = createMapFrame(168, 96);
  assert.deepEqual(f.toMap(0, 0), [84, 84]);
  assert.ok(f.toMap(50, 0)[0] > 84, 'east is right');
  assert.ok(f.toMap(0, -50)[1] < 84, 'north is up');
  assert.ok(f.toMap(0, WORLD.quayZ)[1] > 84, 'the quay is in the lower half');
});

test('minimap: every district centre lands inside the map', () => {
  const f = createMapFrame(168, 96);
  for (const d of DISTRICTS) {
    const [x, y] = f.toMap(d.x, d.z);
    assert.ok(x >= 0 && x <= 168 && y >= 0 && y <= 168, `${d.id} at ${x},${y}`);
  }
});

test('minimap: far points clamp to the edge instead of leaving the map', () => {
  const f = createMapFrame(168, 96);
  assert.deepEqual(clampToMap(f, -50, 400, 4), [4, 164]);
  assert.deepEqual(clampToMap(f, 80, 80, 4), [80, 80]);
});

test('minimap: the arrow points down the map when the player faces +Z and right when facing +X', () => {
  const tip = (yaw) => {
    const a = arrowRotation(yaw); // canvas rotate(a) applied to the "up" vector (0, -1)
    return [Math.sin(a), -Math.cos(a)];
  };
  const south = tip(0);
  assert.ok(Math.abs(south[0]) < 1e-9 && south[1] > 0.99, 'yaw 0 faces +Z: down');
  const east = tip(Math.PI / 2);
  assert.ok(east[0] > 0.99 && Math.abs(east[1]) < 1e-9, 'yaw 90deg faces +X: right');
});
