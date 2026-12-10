import test from 'node:test';
import assert from 'node:assert/strict';
import { pushOut, rotateXZ, createCollisionWorld, clampToBounds } from '../src/logic/collision.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('rotateXZ: +yaw turns +Z toward +X', () => {
  const [x, z] = rotateXZ(0, 1, Math.PI / 2);
  near(x, 1);
  near(z, 0);
});

test('circle is left alone when clear of a box', () => {
  const [x, z, hit] = pushOut(5, 0, 0.5, { kind: 'box', x: 0, z: 0, hx: 2, hz: 2, yaw: 0 });
  assert.equal(hit, false);
  assert.deepEqual([x, z], [5, 0]);
});

test('circle overlapping a box face is pushed straight out', () => {
  const [x, z, hit] = pushOut(2.2, 0.3, 0.5, { kind: 'box', x: 0, z: 0, hx: 2, hz: 2, yaw: 0 });
  assert.equal(hit, true);
  near(x, 2.5);
  near(z, 0.3);
});

test('circle centre inside a box exits through the nearest face', () => {
  const [x, z, hit] = pushOut(0.2, 1.8, 0.4, { kind: 'box', x: 0, z: 0, hx: 3, hz: 2, yaw: 0 });
  assert.equal(hit, true);
  near(x, 0.2);
  near(z, 2.4);
});

test('rotated box pushes along its own axes', () => {
  // Box long along local X, rotated 90deg: long axis now lies along world Z.
  const box = { kind: 'box', x: 0, z: 0, hx: 4, hz: 1, yaw: Math.PI / 2 };
  assert.equal(pushOut(3, 0, 0.5, box)[2], false);
  const [x, z, hit] = pushOut(1.2, 3, 0.5, box);
  assert.equal(hit, true);
  near(x, 1.5);
  near(z, 3);
});

test('circle vs circle', () => {
  const [x, z, hit] = pushOut(0.5, 0, 0.5, { kind: 'circle', x: 0, z: 0, r: 1 });
  assert.equal(hit, true);
  near(x, 1.5);
  near(z, 0);
});

test('walking in small steps never ends up inside a collider', () => {
  const cols = [
    { kind: 'box', x: 0, z: 0, hx: 2, hz: 2, yaw: 0.3 },
    { kind: 'box', x: 7, z: 0, hx: 2, hz: 2, yaw: -0.2 },
    { kind: 'circle', x: 3.5, z: 5, r: 1 },
  ];
  const world = createCollisionWorld(cols, 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let x = -8;
  let z = -8;
  for (let i = 0; i < 4000; i++) {
    // Wander toward random targets (often straight through the obstacles).
    const tx = rnd() * 20 - 8;
    const tz = rnd() * 16 - 8;
    const d = Math.hypot(tx - x, tz - z) || 1;
    [x, z] = world.resolve(x + ((tx - x) / d) * 0.15, z + ((tz - z) / d) * 0.15, 0.4);
    for (const col of cols) {
      const [nx, nz] = pushOut(x, z, 0.4, col);
      assert.ok(Math.hypot(nx - x, nz - z) < 0.02, 'penetration at step ' + i);
    }
  }
});

test('world.blocked + query use the grid', () => {
  const world = createCollisionWorld([{ kind: 'box', x: 40, z: -40, hx: 3, hz: 3, yaw: 0 }]);
  assert.equal(world.blocked(40, -40, 0.4), true);
  assert.equal(world.blocked(0, 0, 0.4), false);
  assert.equal(world.query(0, 0, 1).length, 0);
});

test('clampToBounds', () => {
  assert.deepEqual(clampToBounds(200, -300, 100, 90), [100, -90]);
});
