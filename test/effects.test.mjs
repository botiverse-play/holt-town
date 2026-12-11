// The small pure pieces behind the crash effects: the puff pool (smoke, fire, sparks) and
// the panelled box the car bodies are made of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { yawPitchRollQuat } from '../src/logic/attitude.js';
import { createPanelBox, mergeGeometry, meshVolume } from '../src/logic/panelbox.js';
import { PUFF, PUFF_KINDS, createPuffs, emitCount, emitPuffs, puffOpacity, puffSize, stepPuffs } from '../src/logic/puffs.js';

test('puffs: the pool never grows, every puff dies, and nothing is NaN on the way', () => {
  const pool = createPuffs(40);
  assert.equal(emitPuffs(pool, PUFF.smoke, 25, 1, 2, 3), 25);
  assert.equal(emitPuffs(pool, PUFF.fire, 25, 1, 2, 3), 15, 'the rest is dropped');
  assert.equal(pool.count, 40);
  assert.equal(emitPuffs(pool, PUFF.spark, 5, 0, 0, 0), 0);
  assert.equal(pool.x.length, 40);
  const longest = Math.max(...PUFF_KINDS.map((k) => k.life[1]));
  let last = pool.count;
  for (let t = 0; t < longest + 0.1; t += 1 / 60) {
    const n = stepPuffs(pool, 1 / 60);
    assert.ok(n <= last);
    last = n;
    for (let i = 0; i < n; i++) {
      assert.ok(Number.isFinite(pool.x[i] + pool.y[i] + pool.z[i]));
      assert.ok(puffSize(pool, i) > 0);
      const o = puffOpacity(pool, i);
      assert.ok(o >= 0 && o <= 1, `opacity ${o}`);
      assert.ok(pool.age[i] < pool.life[i]);
    }
  }
  assert.equal(pool.count, 0);
});

test('puffs: smoke rises and swells, sparks fall, fire shrinks; a new puff in a slot gets a new serial', () => {
  const pool = createPuffs(64);
  emitPuffs(pool, PUFF.smoke, 8, 0, 1, 0);
  emitPuffs(pool, PUFF.spark, 8, 10, 1, 0);
  emitPuffs(pool, PUFF.fire, 8, 20, 1, 0);
  const size0 = Array.from({ length: 24 }, (_, i) => puffSize(pool, i));
  const born = Array.from(pool.born.slice(0, 24));
  assert.equal(new Set(born).size, 24);
  for (let i = 0; i < 18; i++) stepPuffs(pool, 1 / 60); // 0.3 s: nothing has died yet
  assert.equal(pool.count, 24);
  for (let i = 0; i < 8; i++) {
    assert.ok(pool.y[i] > 1.1, 'smoke climbs');
    assert.ok(puffSize(pool, i) > size0[i]);
    assert.ok(puffSize(pool, 16 + i) < size0[16 + i], 'flames shrink');
    assert.ok(pool.vy[8 + i] < 1, 'gravity has hold of the sparks');
  }
  // An emitter moving at 10 m/s leaves its puffs with that speed.
  const moving = createPuffs(4);
  emitPuffs(moving, PUFF.smoke, 4, 0, 0, 0, 10, 0, 0);
  assert.ok(Array.from(moving.vx).every((v) => v > 9));
  // Dead slots are refilled by the last live puff; a later emit there has a serial of its own.
  for (let i = 0; i < 600; i++) stepPuffs(pool, 1 / 60);
  emitPuffs(pool, PUFF.dust, 3, 0, 0, 0);
  assert.ok(Array.from(pool.born.slice(0, 3)).every((b) => !born.includes(b)));
});

test('puffs: a steady emitter keeps its rate at any frame rate', () => {
  for (const hz of [30, 60, 144]) {
    const carry = { acc: 0 };
    let total = 0;
    for (let i = 0; i < hz * 4; i++) total += emitCount(carry, 7, 1 / hz);
    assert.ok(Math.abs(total - 28) <= 1, `${hz} Hz: ${total}`);
  }
});

test('the panelled box is closed, faces outward, fills its bounds and has panels to dent', () => {
  const [w, h, d] = [1.8, 0.56, 4.3];
  const g = createPanelBox(w, h, d, 0.12, 0.3);
  const v = g.vertices;
  assert.equal(v.length % 8, 0);
  assert.equal(g.indices.length % 3, 0);
  assert.ok(g.indices.every((i) => i < v.length / 8));
  // Closed: every edge is shared by exactly two triangles.
  const edges = new Map();
  for (let t = 0; t < g.indices.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = g.indices[t + k];
      const b = g.indices[t + ((k + 1) % 3)];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  assert.ok([...edges.values()].every((n) => n === 2), 'open or doubled edges');
  // Facing outward, and only the rounded edges are missing from the full box.
  const volume = meshVolume(g);
  assert.ok(volume > w * h * d * 0.96 && volume < w * h * d, `volume ${volume}`);
  let inside = 0;
  for (let i = 0; i < v.length; i += 8) {
    assert.ok(Math.abs(v[i]) <= w / 2 + 1e-6 && Math.abs(v[i + 1]) <= h / 2 + 1e-6 && Math.abs(v[i + 2]) <= d / 2 + 1e-6);
    assert.ok(Math.abs(Math.hypot(v[i + 3], v[i + 4], v[i + 5]) - 1) < 1e-5, 'unit normals');
    // Normals point away from the centre line.
    assert.ok(v[i] * v[i + 3] + v[i + 1] * v[i + 4] + v[i + 2] * v[i + 5] > 0);
    if (Math.abs(v[i + 2]) < d / 2 - 0.3 && Math.abs(v[i]) < w / 2 - 0.3) inside++;
  }
  assert.ok(inside > 80, `only ${inside} vertices away from the edges`);
  assert.ok(v.length / 8 < 1200, 'still a small mesh');
  // A thin panel works too (the radius is cut down to fit).
  const thin = createPanelBox(1.6, 0.05, 1.1, 0.03, 0.7);
  assert.ok(meshVolume(thin) > 1.6 * 0.05 * 1.1 * 0.9);
});

test('shapes merged into one keep their size, and are turned and moved as their entities would have been', () => {
  const a = createPanelBox(1, 2, 3, 0.1, 0.5);
  const b = createPanelBox(0.5, 0.5, 4, 0.05, 0.5);
  const both = mergeGeometry([
    { geometry: a, at: [10, 0, 0] },
    { geometry: b, at: [0, 5, 0], turn: ['x', Math.PI / 2] },
  ]);
  assert.equal(both.vertices.length, a.vertices.length + b.vertices.length);
  assert.equal(both.indices.length, a.indices.length + b.indices.length);
  assert.ok(Math.abs(meshVolume(both) - meshVolume(a) - meshVolume(b)) < 1e-4, 'still closed, still facing outward');
  let lo = [Infinity, Infinity, Infinity];
  let hi = [-Infinity, -Infinity, -Infinity];
  // The second shape: 4 m long along Z, turned a quarter about X it stands 4 m tall (+Z goes to -Y).
  for (let i = a.vertices.length; i < both.vertices.length; i += 8) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], both.vertices[i + k]);
      hi[k] = Math.max(hi[k], both.vertices[i + k]);
    }
    const n = Math.hypot(both.vertices[i + 3], both.vertices[i + 4], both.vertices[i + 5]);
    assert.ok(Math.abs(n - 1) < 1e-5, 'normals stay unit');
  }
  assert.deepEqual(lo.map((n) => +n.toFixed(4)), [-0.25, 3, -0.25]);
  assert.deepEqual(hi.map((n) => +n.toFixed(4)), [0.25, 7, 0.25]);
  // The first is only moved.
  assert.ok(Math.abs(both.vertices[0] - (a.vertices[0] + 10)) < 1e-6 && both.vertices[3] === a.vertices[3]);
  // A point on +Y turned a quarter about Z goes to -X, as the engine's Euler rotation about Z does.
  const tip = mergeGeometry([{ geometry: { vertices: new Float32Array([0, 1, 0, 0, 1, 0, 0, 0]), indices: new Uint32Array([0, 0, 0]) }, at: [0, 0, 0], turn: ['z', Math.PI / 2] }]);
  assert.deepEqual([...tip.vertices.slice(0, 3)].map((n) => +n.toFixed(6) + 0), [-1, 0, 0]);
});
