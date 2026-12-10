// The small pure pieces behind the crash effects: the puff pool (smoke, fire, sparks), the tumbling-box
// helpers for debris, and the panelled box the car bodies are made of.
import test from 'node:test';
import assert from 'node:assert/strict';
import { yawPitchRollQuat } from '../src/logic/attitude.js';
import { createPanelBox, meshVolume } from '../src/logic/panelbox.js';
import { PUFF, PUFF_KINDS, createPuffs, emitCount, emitPuffs, puffOpacity, puffSize, stepPuffs } from '../src/logic/puffs.js';
import { boxHalfHeight, layFlat } from '../src/logic/tumble.js';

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

test('a tumbling box: how high it stands, and it ends up on its flat side', () => {
  const half = [0.9, 0.03, 0.5]; // a hood panel
  const level = [0, 0, 0, 1];
  assert.ok(Math.abs(boxHalfHeight(level, half) - 0.03) < 1e-9);
  const onEdge = yawPitchRollQuat(0, 0, Math.PI / 2); // rolled onto its long edge
  assert.ok(Math.abs(boxHalfHeight(onEdge, half) - 0.9) < 1e-6);
  const onEnd = yawPitchRollQuat(0, Math.PI / 2, 0);
  assert.ok(Math.abs(boxHalfHeight(onEnd, half) - 0.5) < 1e-6);
  // From any attitude, repeated small turns bring the thin axis upright and keep the heading it had.
  for (const start of [yawPitchRollQuat(0.7, 1.1, -0.4), yawPitchRollQuat(-2, -0.3, 2.9), onEdge, yawPitchRollQuat(1, 3.0, 0.2)]) {
    let q = [...start];
    let left = Infinity;
    for (let i = 0; i < 80; i++) {
      const before = layFlat(q, half, 0.15, q);
      assert.ok(before <= left + 1e-9, 'never turns away');
      left = before;
      assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-6, 'stays a unit quaternion');
    }
    assert.ok(left < 0.01, `still ${left} rad off`);
    assert.ok(Math.abs(boxHalfHeight(q, half) - 0.03) < 2e-3, 'lying flat');
  }
  // Already flat (either way up): nothing to do.
  const out = [0, 0, 0, 1];
  assert.ok(layFlat(level, half, 1, out) < 1e-9);
  assert.deepEqual(out, level);
  assert.ok(layFlat(yawPitchRollQuat(0.5, Math.PI, 0), half, 1, out) < 1e-6, 'upside down is flat too');
  // A wheel (thin along its own Y) lies down on its side; a bumper (long in X) on one of its long faces.
  const bumper = [0.92, 0.1, 0.08];
  const q = [0, 0, 0, 1];
  layFlat(yawPitchRollQuat(0.2, 0.3, 1.2), bumper, 1, q);
  assert.ok(Math.abs(boxHalfHeight(q, bumper) - 0.08) < 1e-6);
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
