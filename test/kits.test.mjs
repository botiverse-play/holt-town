// The town's colliders come from the engine's description of each kit (describeShape) since 0.89.9.
// test/fixtures/hand-colliders.json is what the game computed by itself before that (a vertex walk for the
// footprint, a 0.92 shrink, and hand-placed post circles for gates and canopies): this file holds the two
// against each other and walks the pieces whose colliders are now the engine's parts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './helpers/engine.mjs';
import { pieceColliders, pieceRoofs, pieces } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { HELI, surfaceUnder } from '../src/logic/flight.js';
import { FOOT, JUMP_REACH, createFootBody, stepFoot } from '../src/logic/foot.js';
import * as L from '../src/logic/layout.js';

const { getSceneKitPresetFacts3D } = await import('@holtjs/stage/entity');
const { computeKitShape3D, createProceduralHarborGeometry3D } = await import('@holtjs/stage/pbr3d');

const hand = JSON.parse(fs.readFileSync(new URL('./fixtures/hand-colliders.json', import.meta.url), 'utf8'));
const group = (list) => {
  const map = new Map();
  for (const c of list) map.set(c.piece, [...(map.get(c.piece) || []), c]);
  return map;
};
const before = group(hand);
const walls = group(pieceColliders);
const roofs = group(pieceRoofs);
const collision = createCollisionWorld(pieceColliders);
const parts = pieces.filter((p) => p.collide === 'parts');
const DT = 1 / 60;

function inside(c, x, z) {
  if (c.kind === 'circle') return Math.hypot(x - c.x, z - c.z) < c.r;
  const sin = Math.sin(-(c.yaw || 0));
  const cos = Math.cos(-(c.yaw || 0));
  return Math.abs((x - c.x) * cos + (z - c.z) * sin) <= c.hx && Math.abs(-(x - c.x) * sin + (z - c.z) * cos) <= c.hz;
}
const reach = (c) => (c.kind === 'circle' ? c.r : Math.hypot(c.hx, c.hz));

/** Ground covered by the old colliders only, by the new ones only, and by both (m2), on a 5 cm grid. */
function areas(a, b) {
  const all = [...a, ...b];
  const x0 = Math.min(...all.map((c) => c.x - reach(c)));
  const x1 = Math.max(...all.map((c) => c.x + reach(c)));
  const z0 = Math.min(...all.map((c) => c.z - reach(c)));
  const z1 = Math.max(...all.map((c) => c.z + reach(c)));
  const h = 0.05;
  const out = { freed: 0, solid: 0, both: 0 };
  for (let x = x0; x <= x1; x += h) {
    for (let z = z0; z <= z1; z += h) {
      const ia = a.some((c) => inside(c, x, z));
      const ib = b.some((c) => inside(c, x, z));
      if (ia && ib) out.both += h * h;
      else if (ia) out.freed += h * h;
      else if (ib) out.solid += h * h;
    }
  }
  return out;
}

test('a piece with one collider has the one the game used to work out by itself', (t) => {
  // The two the engine knows to be round where the table had not said so.
  const nowRound = new Set(['glasshouse-pavilion', 'boulder']);
  const worst = [];
  let checked = 0;
  for (const p of pieces) {
    if (p.collide === 'parts' || !before.has(p.id)) continue;
    const [a] = before.get(p.id);
    const list = walls.get(p.id);
    assert.equal(list.length, 1, `${p.id}: one collider`);
    assert.equal(roofs.has(p.id), false, `${p.id}: nothing overhead`);
    const [b] = list;
    assert.equal(b.kind, nowRound.has(p.preset) ? 'circle' : a.kind, `${p.id} ${p.preset}`);
    // The size across, whichever shape: a circle's radius was the larger half extent.
    const size = (c) => (c.kind === 'circle' ? [c.r, c.r] : [c.hx, c.hz]);
    const sa = b.kind === a.kind ? size(a) : [Math.max(a.hx, a.hz), Math.max(a.hx, a.hz)];
    const sb = size(b);
    const d = Math.max(Math.hypot(a.x - b.x, a.z - b.z), Math.abs(sa[0] - sb[0]), Math.abs(sa[1] - sb[1]), Math.abs(a.top - b.top));
    worst.push({ d, id: p.id, preset: p.preset });
    // 13 cm: the three presets with a turning part (pad, helicopter, toll booth) are measured at the angle
    // the component shows them at; the old test helper generated them at another.
    assert.ok(d < 0.13, `${p.id} ${p.preset}: ${d.toFixed(3)} m from the hand-written collider`);
    if (b.kind === 'box') assert.ok(Math.abs(Math.sin(a.yaw - b.yaw)) < 1e-6 || Math.abs(Math.cos(a.yaw - b.yaw)) > 1 - 1e-6, `${p.id}: yaw`);
    assert.equal(b.deck, a.deck, `${p.id}: deck`);
    checked++;
  }
  worst.sort((p, q) => q.d - p.d);
  t.diagnostic(`${checked} pieces; furthest from the hand-written collider: ${worst.slice(0, 5).map((w) => `${w.preset} ${w.d.toFixed(3)} m`).join(', ')}`);
  assert.ok(checked > 90);
  // All but a handful are the same to the millimetre.
  t.diagnostic(`further than 5 mm: ${worst.filter((w) => w.d > 0.005).map((w) => `${w.preset} ${w.d.toFixed(3)}`).join(", ")}`);
  assert.ok(worst.filter((w) => w.d > 0.005).length <= 8, worst.filter((w) => w.d > 0.005).map((w) => `${w.preset} ${w.d.toFixed(3)}`).join(', '));
});

test('gates and canopies: the engine\'s parts against the hand-placed posts', (t) => {
  assert.equal(parts.length, 7);
  for (const p of parts) {
    const a = before.get(p.id);
    const b = walls.get(p.id);
    assert.ok(b.length >= 1 && roofs.get(p.id).length >= 1, `${p.id}: something to walk round and something overhead`);
    const area = areas(a, b);
    const misses = a.filter((c) => !b.some((w) => inside(w, c.x, c.z))).length;
    t.diagnostic(
      `${p.preset}: ${a.length} hand posts -> ${b.length} walls + ${roofs.get(p.id).length} overhead; ` +
        `${area.freed.toFixed(1)} m2 no longer solid, ${area.solid.toFixed(1)} m2 newly solid; ${misses} hand post(s) stood where the engine has nothing`,
    );
    // No wall is higher than the piece, none is under the ground, and every one belongs to this piece's place.
    for (const w of [...b, ...roofs.get(p.id)]) assert.ok(Math.hypot(w.x - p.x, w.z - p.z) < 12 && w.top > 0 && w.top < 9, `${p.id}`);
  }
  // The posts the table had for the torii, the billboard and the station canopy stood beside the real ones.
  const torii = pieces.find((p) => p.preset === 'torii-archway');
  const posts = walls.get(torii.id);
  assert.deepEqual(posts.map((c) => c.kind), ['circle', 'circle']);
  assert.ok(posts.every((c) => Math.abs(Math.abs(c.x - torii.x) - 2.07) < 0.02 && Math.abs(c.r - 0.48) < 0.02), 'two round posts 2.07 m either side');
  assert.ok(before.get(torii.id).every((c) => Math.abs(Math.abs(c.x - torii.x) - 3.12) < 0.02), 'the table had them at 3.12 m');
  const billboard = pieces.find((p) => p.preset === 'billboard-gantry');
  assert.ok(walls.get(billboard.id).every((c) => Math.hypot(c.x - billboard.x, c.z - billboard.z) < 0.01), 'one mast in the middle, not two at the ends');
});

test('gates are walked through, canopies walked under, and what stands under them is solid', () => {
  const env = { near: (x, z) => collision.query(x, z, 1.4), groundAt: L.standHeight, constrain: L.constrainToWalkable };
  const walk = (x, z, dx, dz, seconds, jump = false) => {
    const b = createFootBody(x, L.standHeight(x, z), z);
    for (let i = 0; i < seconds * 60; i++) stepFoot(b, DT, { move: { x: dx, z: dz }, jump: jump && i === 0 }, env);
    return b;
  };
  // Through the torii, between its posts.
  const torii = pieces.find((p) => p.preset === 'torii-archway');
  const through = walk(torii.x, torii.z + 3, 0, -1, 2);
  assert.ok(through.z < torii.z - 2 && Math.abs(through.x - torii.x) < 1e-9, `through the gate: z=${through.z}`);
  const post = walls.get(torii.id)[0];
  assert.ok(walk(post.x, post.z + 3, 0, -1, 2).z > post.z, 'not through a post');
  // Under the beam of the traffic gantry, beside its mast.
  const gantry = pieces.find((p) => p.preset === 'traffic-gantry');
  assert.ok(walk(gantry.x + 2, gantry.z + 3, 0, -1, 2).z < gantry.z - 2, 'under the gantry');
  // The station platform is a platform: a wall at a walk, stood on after a jump, with the roof far overhead.
  const canopy = pieces.find((p) => p.preset === 'station-canopy-clock');
  const slab = walls.get(canopy.id).find((c) => c.kind === 'box' && c.hx * c.hz > 10);
  assert.ok(slab.top > FOOT.stepUp && slab.top < JUMP_REACH, `platform ${slab.top} m high`);
  const stopped = walk(canopy.x - 6, canopy.z, 1, 0, 2);
  assert.ok(stopped.x < canopy.x - slab.hz && stopped.y === 0, 'the platform edge stops a walker');
  const up = walk(canopy.x - 4.4, canopy.z, 1, 0, 1.2, true);
  assert.ok(up.grounded && Math.abs(up.y - slab.top) < 0.04 && up.on && up.on.piece === canopy.id, `on the platform: y=${up.y}`);
  assert.ok(roofs.get(canopy.id).every((c) => c.top > slab.top + L.HEADROOM));
  // The pump island of the filling station is a kerb: stepped onto, and the pumps on it are walls.
  const station = pieces.find((p) => p.preset === 'gas-station-canopy');
  const island = walls.get(station.id).find((c) => c.top - L.groundHeight(station.x, station.z) < FOOT.stepUp);
  assert.ok(island, 'the island is low enough to step onto');
});

/**
 * Walk from (x, z) along (dx, dz) for seven seconds and count how often, in the last second, the body turned
 * back on itself: at rest or sliding along a wall it never does, caught between two colliders it does every
 * few frames.
 */
function reversals(env, x, z, dx, dz) {
  const b = createFootBody(x, env.groundAt(x, z), z);
  let last = null;
  let flips = 0;
  for (let i = 0; i < 420; i++) {
    const from = [b.x, b.y, b.z];
    stepFoot(b, DT, { move: { x: dx, z: dz } }, env);
    const d = [b.x - from[0], b.y - from[1], b.z - from[2]];
    if (i < 360 || Math.hypot(...d) < 1e-4) continue;
    if (last && d[0] * last[0] + d[1] * last[1] + d[2] * last[2] < 0) flips++;
    last = d;
  }
  return flips;
}

test('pressing into any side of a gate or canopy ends at rest, not in a jitter', () => {
  // What the check is for: a low step 20 cm short of a higher platform, as the engine's parts give for the
  // dojo's ring. The walker climbs the step, loses it underfoot before the platform, drops, and is pushed back.
  const trap = [
    { kind: 'box', x: 0, z: -5, hx: 5, hz: 5, yaw: 0, top: 0.39 },
    { kind: 'box', x: 0, z: 0.44, hx: 1.8, hz: 0.24, yaw: 0, top: 0.21 },
  ];
  assert.ok(reversals({ near: () => trap, groundAt: () => 0 }, 0, 3, 0, -1) > 5, 'the check sees a jitter when there is one');

  const env = { near: (x, z) => collision.query(x, z, 1.4), groundAt: L.standHeight, constrain: L.constrainToWalkable };
  for (const p of parts) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (const offset of [0, 0.9, -1.7]) {
        // At the piece from 9 m out, along a line that passes `offset` beside its centre.
        const dx = -Math.cos(a);
        const dz = -Math.sin(a);
        const flips = reversals(env, p.x + Math.cos(a) * 9 - dz * offset, p.z + Math.sin(a) * 9 + dx * offset, dx, dz);
        assert.ok(flips <= 1, `${p.id} ${p.preset} from ${Math.round((a * 180) / Math.PI)} deg, ${offset} m off: turned back ${flips} times in a second`);
      }
    }
  }
});

test('from the air a canopy is a roof: the helicopter comes down on it, not through it', () => {
  const air = [...pieceColliders, ...pieceRoofs];
  for (const preset of ['station-canopy-clock', 'gas-station-canopy']) {
    const p = pieces.find((q) => q.preset === preset);
    const top = Math.max(...roofs.get(p.id).map((c) => c.top));
    const s = surfaceUnder(p.x, p.z, top + 10, air.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) < 14));
    assert.deepEqual(s, { floor: top, landable: false, kind: 'roof' });
    // The hand-placed posts alone left the middle open down to the ground.
    const old = surfaceUnder(p.x, p.z, top + 10, before.get(p.id));
    assert.equal(old.kind, 'ground', preset);
    assert.ok(HELI.footRadius > 0);
  }
});

test('the piers the walker stands on are where the engine builds their planks', () => {
  const piers = pieces.filter((p) => p.preset === 'wooden-pier');
  assert.equal(piers.length, L.DECKS.length);
  piers.forEach((p, i) => {
    const deck = L.DECKS[i];
    const [planks] = computeKitShape3D(createProceduralHarborGeometry3D({ preset: p.preset, ...p.opts })).colliders;
    assert.equal(planks.shape, 'box');
    assert.ok(Math.abs(p.x - deck.x) < 1e-9 && Math.abs(p.z - deck.z) < 1e-9);
    assert.ok(Math.abs(p.y + planks.max[1] - deck.y) < 0.005, `deck height ${p.y + planks.max[1]}`);
    // The table's deck is the pier's nominal size; the planks are 10 cm narrower a side and 5 cm shorter an end.
    assert.ok(Math.abs(planks.max[0] - deck.hx) < 0.11 && Math.abs(planks.max[2] - deck.hz) < 0.06);
  });
});

test('traffic: the length and the nose of each vehicle are the engine\'s facts of its preset', () => {
  const was = { 'patrol-cruiser': 2.3, 'broadcast-van': 2.25, 'delivery-scooter': 1.1, 'ambulance-van': 2.4 };
  for (const spec of L.TRAFFIC_CARS) {
    const facts = getSceneKitPresetFacts3D('service-craft', spec.preset);
    assert.equal(facts.front, '+z', spec.preset);
    const halfLength = (facts.size[2] / 2) * spec.s;
    assert.ok(halfLength <= was[spec.preset] && halfLength > was[spec.preset] * 0.94, `${spec.preset}: ${halfLength.toFixed(3)} (the table had ${was[spec.preset]})`);
  }
});
