import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/logic/layout.js';
import { createCollisionWorld } from '../src/logic/collision.js';
import { pieceColliders as colliders, pieceRoofs as roofs, pieces } from './helpers/world.mjs';

const { getSceneKitPresetFacts3D } = await import('@holtjs/stage/entity');

const world = createCollisionWorld(colliders);

test('at least 8 distinct engine kits are placed as districts', () => {
  const kits = new Set(pieces.map((p) => p.kit).filter((k) => k !== 'box' && k !== 'rock'));
  assert.ok(kits.size >= 8, `only ${kits.size} kits`);
  assert.equal(kits.size, 18, 'all 18 kits are used');
});

test('every preset in the table exists in the engine, and every solid piece got colliders from it', () => {
  const solid = new Set([...colliders, ...roofs].map((c) => c.piece));
  for (const p of pieces) {
    if (p.kit === 'box') continue;
    if (p.kit !== 'rock') assert.ok(getSceneKitPresetFacts3D(p.kit, p.preset), `${p.id}: the engine has no ${p.kit}/${p.preset}`);
    assert.equal(solid.has(p.id), p.collide !== 'none', `${p.id} ${p.kit}/${p.preset}`);
  }
});

test('ground is flat in town, sunk in the harbour, raised at the rim', () => {
  assert.equal(L.groundHeight(0, 0), 0);
  assert.equal(L.groundHeight(40, -40), 0);
  assert.ok(L.groundHeight(0, 75) < -3);
  assert.ok(L.groundHeight(-108, 0) > 5);
  assert.ok(L.groundHeight(-68, -68) > 3, 'observatory mound');
});

test('surfaces: road, sidewalk, plaza, grass', () => {
  assert.equal(L.surfaceAt(0, 20), L.SURFACE.road);
  assert.equal(L.surfaceAt(5.5, 20), L.SURFACE.path);
  assert.equal(L.surfaceAt(-26, -30), L.SURFACE.stone);
  assert.equal(L.surfaceAt(-80, 0), L.SURFACE.grass);
});

test('splat map has exactly one layer per texel', () => {
  const res = 64;
  const data = L.buildSplatMap(res);
  for (let i = 0; i < res * res; i++) {
    assert.equal(data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] + data[i * 4 + 3], 255);
  }
});

test('no solid piece blocks a road', () => {
  for (const road of L.ROADS) {
    for (let i = 0; i + 1 < road.points.length; i++) {
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        assert.equal(world.blocked(x, z, 2.2), false, `road ${road.id} blocked at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
  }
});

test('solid pieces do not overlap each other', () => {
  const boxes = colliders.filter((c) => c.kind === 'box');
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.piece === b.piece) continue; // the parts of one piece
      if (a.piece.split(':')[0] === 'railway' && b.piece.split(':')[0] === 'railway') continue; // train sits on its rails
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      const inA = Math.min(a.hx, a.hz);
      const inB = Math.min(b.hx, b.hz);
      assert.ok(d > inA + inB - 0.3, `${a.piece} overlaps ${b.piece} (d=${d.toFixed(2)})`);
    }
  }
});

test('player and bicycle spawn on free ground', () => {
  assert.equal(world.blocked(L.WORLD.spawn.x, L.WORLD.spawn.z, 0.6), false);
  assert.equal(world.blocked(L.WORLD.bikeSpawn.x, L.WORLD.bikeSpawn.z, 0.9), false);
});

test('walkways are free of solid pieces', () => {
  for (const w of L.WALKWAYS) {
    for (let i = 0; i + 1 < w.points.length; i++) {
      const [ax, az] = w.points[i];
      const [bx, bz] = w.points[i + 1];
      const n = Math.ceil(Math.hypot(bx - ax, bz - az));
      for (let k = 0; k <= n; k++) {
        const x = ax + ((bx - ax) * k) / n;
        const z = az + ((bz - az) * k) / n;
        assert.equal(world.blocked(x, z, 0.5), false, `walkway ${w.id} blocked at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
  }
});

test('pedestrians and cars start inside their routes', () => {
  for (const p of L.PEDESTRIANS) {
    const w = L.WALKWAYS.find((x) => x.id === p.walkway);
    assert.ok(w && p.dist < L.polylineLength(w.points));
  }
  for (const c of L.TRAFFIC_CARS) {
    const lane = L.TRAFFIC_LANES.find((x) => x.id === c.lane);
    assert.ok(lane && c.dist < L.polylineLength(lane.points), `${c.lane} ${c.dist}`);
  }
  for (const lane of L.TRAFFIC_LANES) for (const n of lane.next) assert.ok(L.TRAFFIC_LANES.some((x) => x.id === n));
});

test('trees are deterministic and stay off roads, plazas and water', () => {
  const a = L.scatterTrees(40);
  const b = L.scatterTrees(40);
  assert.deepEqual(a, b);
  assert.ok(a.length >= 30);
  for (const t of a) {
    assert.equal(L.surfaceAt(t.x, t.z), L.SURFACE.grass);
    assert.ok(t.z < L.WORLD.quayZ);
  }
});

test('water edge: cannot walk into the harbour, can walk a pier', () => {
  assert.deepEqual(L.constrainToWalkable(30, 70, { x: 30, z: 63 }), [30, L.WORLD.quayZ]);
  const deck = L.DECKS[0];
  assert.deepEqual(L.constrainToWalkable(deck.x, deck.z, { x: deck.x, z: deck.z - 1 }), [deck.x, deck.z]);
  const [x] = L.constrainToWalkable(deck.x + 5, deck.z, { x: deck.x, z: deck.z });
  assert.equal(x, deck.x + deck.hx, 'slides along the deck edge');
  assert.ok(L.standHeight(deck.x, deck.z) > 0);
});

test('roundCorners keeps endpoints', () => {
  const pts = L.roundCorners([[0, 0], [0, 10], [10, 10]]);
  assert.deepEqual(pts[0], [0, 0]);
  assert.deepEqual(pts[pts.length - 1], [10, 10]);
  assert.ok(pts.length > 3);
});
