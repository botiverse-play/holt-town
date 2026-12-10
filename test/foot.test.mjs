// The body on foot through the logic layer, against the real town colliders: jump arc, what can be stood on,
// what still blocks, sprinting.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/engine.mjs';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import {
  FOOT, JUMP_REACH, JUMP_SPEED, createFootBody, crouchOf, footSurface, footWalls, sprintOf, stepFoot, topOf,
} from '../src/logic/foot.js';
import * as L from '../src/logic/layout.js';

const DT = 1 / 60;
const collision = createCollisionWorld(pieceColliders);
const town = (extra = []) => ({
  near: (x, z) => [...collision.query(x, z, 1.4), ...extra],
  groundAt: L.standHeight,
  constrain: L.constrainToWalkable,
});
const flat = (colliders = []) => ({ near: () => colliders, groundAt: () => 0 });
const pad = pieceColliders.find((c) => c.deck != null);
const NONE = { x: 0, z: 0 };

/**
 * Step for `seconds` with a fixed input; `jump` is pressed on the first frame only, `untilLanded` stops at
 * the first touchdown. Returns what was seen.
 */
function run(body, env, seconds, { move = NONE, sprint = false, jump = false, untilLanded = false } = {}) {
  const seen = { top: body.y, launched: false, landed: false, frames: 0 };
  for (let t = 0; t < seconds - 1e-9 && !(untilLanded && seen.landed); t += DT) {
    const out = stepFoot(body, DT, { move, sprint, jump: jump && seen.frames === 0 }, env);
    seen.frames++;
    seen.top = Math.max(seen.top, body.y);
    seen.launched ||= out.launched;
    seen.landed ||= out.landed;
  }
  return seen;
}

test('a standing jump clears 1.6 to 1.8 m and lands where it started', () => {
  const b = createFootBody(0, 0, 0);
  const seen = run(b, flat(), 1.2, { jump: true });
  assert.ok(seen.top > 1.6 && seen.top < 1.8, `apex ${seen.top}`);
  assert.ok(seen.launched && seen.landed && b.grounded);
  assert.equal(b.y, 0);
  assert.equal(b.x, 0);
  assert.ok(Math.abs(JUMP_SPEED ** 2 / (2 * FOOT.gravity) - FOOT.jumpApex) < 1e-9);
  assert.ok(JUMP_REACH > 1.4, 'the helipad deck is within reach');
});

test('the jump is a crouch, a flight and a landing crouch', () => {
  const b = createFootBody(0, 0, 0);
  stepFoot(b, DT, { jump: true }, flat());
  assert.ok(b.grounded && b.windup > 0, 'winds up first');
  let frames = 0;
  while (b.grounded && frames++ < 30) stepFoot(b, DT, {}, flat());
  assert.ok(frames * DT <= 0.1, 'and leaves the ground within a tenth of a second');
  assert.equal(crouchOf(b), 0);
  while (!b.grounded) stepFoot(b, DT, {}, flat());
  assert.ok(crouchOf(b) > 0.8, 'absorbs the landing');
  run(b, flat(), FOOT.landTime + 0.05);
  assert.equal(crouchOf(b), 0);
});

test('a press just before landing is remembered; one in mid-air is not a double jump', () => {
  const b = createFootBody(0, 0, 0);
  run(b, flat(), 0.3, { jump: true });
  const vy = b.vy;
  stepFoot(b, DT, { jump: true }, flat());
  assert.ok(b.vy < vy, 'no second push in the air');
  while (!b.grounded) stepFoot(b, DT, {}, flat());
  assert.ok(run(b, flat(), 0.5).launched === false, 'the early press has expired');
  const c = createFootBody(0, 0, 0);
  run(c, flat(), 0.3, { jump: true });
  while (c.y > 0.3 || c.vy > 0) stepFoot(c, DT, {}, flat());
  stepFoot(c, DT, { jump: true }, flat());
  assert.ok(run(c, flat(), 0.4).launched, 'pressed a moment before touchdown: jumps again');
});

test('air control is reduced: from a standing jump the stick moves the body far less than on the ground', () => {
  const air = createFootBody(0, 0, 0);
  const seen = run(air, flat(), 5, { jump: true });
  assert.ok(seen.landed);
  const a = createFootBody(0, 0, 0);
  stepFoot(a, DT, { jump: true }, flat());
  while (a.grounded) stepFoot(a, DT, {}, flat());
  let frames = 0;
  while (!a.grounded) {
    stepFoot(a, DT, { move: { x: 0, z: 1 } }, flat());
    frames++;
  }
  const walked = FOOT.walkSpeed * frames * DT;
  assert.ok(a.z > 0.4, `some steering in the air: ${a.z} m`);
  assert.ok(a.z < walked * 0.7, `but less than walking: ${a.z} of ${walked} m`);
  // A running jump keeps its speed with the stick let go.
  const r = createFootBody(0, 0, 0);
  run(r, flat(), 0.3, { move: { x: 0, z: 1 } });
  stepFoot(r, DT, { move: { x: 0, z: 1 }, jump: true }, flat());
  while (r.grounded) stepFoot(r, DT, { move: { x: 0, z: 1 } }, flat());
  const z0 = r.z;
  let t = 0;
  while (!r.grounded) {
    stepFoot(r, DT, {}, flat());
    t += DT;
  }
  assert.ok(Math.abs(r.z - z0 - FOOT.walkSpeed * t) < 0.05);
});

test('floors and walls split at the soles, the way the helicopter splits them at its skids', () => {
  const crate = { kind: 'box', x: 0, z: 0, hx: 1, hz: 1, yaw: 0.4, top: 0.9 };
  const kerb = { kind: 'box', x: 5, z: 0, hx: 1, hz: 1, yaw: 0, top: 0.2 };
  const tree = { kind: 'circle', x: 9, z: 0, r: 0.45, top: 6 };
  const endless = { kind: 'circle', x: 12, z: 0, r: 0.5 };
  const all = [crate, kerb, tree, endless];
  assert.deepEqual(footWalls(0, all), [crate, tree, endless]);
  assert.deepEqual(footWalls(0.9, all), [tree, endless]);
  assert.deepEqual(footWalls(1.7, all, false), [tree, endless]);
  assert.equal(topOf(endless), Infinity);
  assert.equal(footSurface(0, 0, 0, all, 0).floor, 0, 'a crate above the soles is not a floor');
  assert.deepEqual(footSurface(0, 0, 1.2, all, 0, false), { floor: 0.9, on: crate });
  assert.deepEqual(footSurface(5, 0, 0, all, 0), { floor: 0.2, on: kerb });
  assert.equal(footSurface(2, 0, 1.2, all, 0, false).on, null, 'beside it is the ground');
  // In the air an edge is caught only if it is nearly reached.
  assert.equal(footSurface(0, 0, 0.7, all, 0, false).floor, 0);
  assert.equal(footSurface(0, 0, 0.8, all, 0, false).floor, 0.9);
});

test('a kerb is walked onto, a crate has to be jumped onto, and walking off its edge falls', () => {
  const kerb = { kind: 'box', x: 0, z: 3, hx: 2, hz: 1, yaw: 0, top: 0.2 };
  const a = createFootBody(0, 0, 0);
  run(a, flat([kerb]), 1, { move: { x: 0, z: 1 } });
  assert.ok(a.grounded && Math.abs(a.y - 0.2) < 0.01 && a.on === kerb);

  const crate = { kind: 'box', x: 0, z: 3, hx: 1, hz: 1, yaw: 0, top: 0.9 };
  const env = flat([crate]);
  const b = createFootBody(0, 0, 0);
  run(b, env, 2, { move: { x: 0, z: 1 } });
  assert.ok(Math.abs(b.z - (2 - FOOT.radius)) < 0.01 && b.y === 0, 'walking: stopped at its side');
  const seen = run(b, env, 1.2, { move: { x: 0, z: 1 }, jump: true, untilLanded: true });
  assert.ok(seen.landed && b.grounded && b.y === 0.9 && b.on === crate, `on the crate: y=${b.y} z=${b.z}`);
  // Walk off the far side: no longer grounded the moment the edge is passed, then down to the ground.
  let fell = false;
  let lowest = 9;
  for (let i = 0; i < 120; i++) {
    stepFoot(b, DT, { move: { x: 0, z: 1 } }, env);
    if (!b.grounded) fell = true;
    lowest = Math.min(lowest, b.y);
  }
  assert.ok(fell && b.grounded && b.y === 0 && lowest === 0, 'fell to the ground and no further');
  assert.ok(b.z > 4 + FOOT.radius - 0.01, 'and is clear of the crate');
});

test('a 3 m wall still blocks, jumping or not, at a walk and at a sprint', () => {
  const wall = { kind: 'box', x: 0, z: 4, hx: 6, hz: 0.5, yaw: 0, top: 3 };
  for (const sprint of [false, true]) {
    const b = createFootBody(0, 0, 0);
    let frames = 0;
    for (let i = 0; i < 600; i++) {
      // Jump again and again while pushing into it.
      stepFoot(b, DT, { move: { x: 0, z: 1 }, sprint, jump: i % 50 === 30 }, flat([wall]));
      assert.ok(b.z <= 3.5 - FOOT.radius + 1e-6, `through the wall at z=${b.z} y=${b.y}`);
      if (!b.grounded) frames++;
    }
    assert.ok(frames > 100, 'it did jump');
    assert.ok(b.grounded && b.y === 0);
  }
  // The same in the real town: every collider taller than the reach keeps the body out at any height a jump gets to.
  const tall = pieceColliders.filter((c) => topOf(c) > JUMP_REACH + 0.5);
  assert.ok(tall.length > 60);
  for (const c of tall.slice(0, 40)) {
    const b = createFootBody(c.x, L.standHeight(c.x, c.z) + FOOT.jumpApex, c.z);
    b.grounded = false;
    stepFoot(b, DT, {}, town());
    assert.ok(!createCollisionWorld([c]).blocked(b.x, b.z, FOOT.radius - 0.02), `${c.piece}: pushed out of it`);
  }
});

test('helipad: jump onto the deck from the street, cross it, walk off the far edge', () => {
  assert.equal(pad.deck, 1.4);
  const env = town();
  const startZ = pad.z + pad.hz + 3;
  const b = createFootBody(pad.x, L.standHeight(pad.x, startZ), startZ);
  const north = { x: 0, z: -1 };
  // Walking alone does not get up there.
  run(b, env, 3, { move: north });
  assert.ok(b.y < 0.1 && Math.abs(b.z - (pad.z + pad.hz + FOOT.radius)) < 0.02, `stopped at the pad's side: z=${b.z}`);
  // From standing right beside it: jump, pushing toward it.
  const seen = run(b, env, 1.2, { move: north, jump: true });
  assert.ok(seen.landed && b.grounded, 'landed');
  assert.equal(b.y, 1.4);
  assert.equal(b.on, pad);
  assert.ok(seen.top < 1.4 + 0.45, 'without going far above it');
  // Walk across. The ground height is the deck all the way.
  while (b.z > pad.z - pad.hz + 0.2) {
    stepFoot(b, DT, { move: north }, env);
    assert.ok(b.grounded && Math.abs(b.y - 1.4) < 1e-9, `on the deck at z=${b.z}: y=${b.y}`);
  }
  // Off the far edge: falls to the ground beyond it, never into the pad.
  const fall = run(b, env, 1.5, { move: north });
  assert.ok(fall.landed && b.grounded);
  assert.ok(Math.abs(b.y - L.standHeight(b.x, b.z)) < 1e-6 && b.on === null, `on the ground: y=${b.y}`);
  assert.ok(b.z < pad.z - pad.hz - FOOT.radius + 0.02, `beyond the pad: z=${b.z}`);
});

test('helipad: a running jump from the street lands on the deck too, and the parked helicopter is solid up there', () => {
  const heli = { kind: 'circle', x: pad.x, z: pad.z, r: 2, top: 1.4 + 4.2 };
  const env = town([heli]);
  const b = createFootBody(pad.x - 3, 0, pad.z + pad.hz + 4);
  const north = { x: 0, z: -1 };
  run(b, env, 0.6, { move: north });
  const seen = run(b, env, 1.2, { move: north, jump: true });
  assert.ok(seen.landed && b.y === 1.4 && b.on === pad, `y=${b.y} z=${b.z}`);
  // Walk at the helicopter: stopped at its side, still on the deck (within boarding range).
  let closest = Infinity;
  for (let i = 0; i < 90 && b.y === 1.4; i++) {
    const d = Math.hypot(heli.x - b.x, heli.z - b.z);
    stepFoot(b, DT, { move: { x: (heli.x - b.x) / d, z: (heli.z - b.z) / d } }, env);
    closest = Math.min(closest, Math.hypot(heli.x - b.x, heli.z - b.z));
  }
  assert.equal(b.y, 1.4);
  assert.ok(Math.abs(closest - (2 + FOOT.radius)) < 0.01, `stopped beside the helicopter: ${closest} m`);
  assert.ok(closest < 4.6, 'inside its boarding range');
});

test('the piers and the dojo platform are stood on; a parked car roof can be jumped onto', () => {
  const env = town();
  const deck = L.DECKS[0];
  const p = createFootBody(deck.x, L.standHeight(deck.x, deck.z), deck.z);
  run(p, env, 1, { jump: true });
  assert.ok(p.grounded && Math.abs(p.y - deck.y) < 1e-6, 'jumping on a pier lands on the pier');
  run(p, env, 2, { move: { x: 1, z: 0 } });
  assert.ok(Math.abs(p.x - (deck.x + deck.hx)) < 1e-6 && p.grounded, 'and its edge still keeps the walker out of the water');

  const dojo = pieceColliders.find((c) => c.piece === 'dojo:0');
  const b = createFootBody(dojo.x, 0, dojo.z + dojo.hz + 2);
  const seen = run(b, env, 1.2, { move: { x: 0, z: -1 }, jump: true });
  assert.ok(seen.landed && b.on && b.on.piece === 'dojo:0' && b.y === topOf(b.on));

  const roof = [-1.1, 0, 1.1].map((o) => ({ kind: 'circle', x: 0, z: 6 + o, r: 1.05, top: 1.34 }));
  const c = createFootBody(-3, 0, 6);
  run(c, flat(roof), 1.5, { move: { x: 1, z: 0 } });
  assert.ok(c.y === 0 && c.x < -1, 'a car is a wall at a walk');
  run(c, flat(roof), 1.2, { move: { x: 1, z: 0 }, jump: true, untilLanded: true });
  assert.ok(c.grounded && c.y === 1.34, 'and a platform after a jump');
});

test('sprint: Shift opens the pace up to about 1.6 times the walk, and a sprinting jump carries further', () => {
  assert.ok(Math.abs(FOOT.sprintSpeed / FOOT.walkSpeed - 1.6) < 0.01);
  const reach = (sprint) => {
    const b = createFootBody(0, 0, 0);
    run(b, flat(), 1, { move: { x: 0, z: 1 }, sprint });
    const z0 = b.z;
    const speed = Math.hypot(b.vx, b.vz);
    stepFoot(b, DT, { move: { x: 0, z: 1 }, sprint, jump: true }, flat());
    while (b.grounded) stepFoot(b, DT, { move: { x: 0, z: 1 }, sprint }, flat());
    const off = b.z;
    while (!b.grounded) stepFoot(b, DT, { move: { x: 0, z: 1 }, sprint }, flat());
    return { speed, length: b.z - off, z0 };
  };
  const walk = reach(false);
  const sprint = reach(true);
  assert.ok(Math.abs(walk.speed - FOOT.walkSpeed) < 1e-9);
  assert.ok(Math.abs(sprint.speed - FOOT.sprintSpeed) < 1e-9);
  assert.ok(sprint.length > walk.length * 1.5, `jump ${walk.length} m walking, ${sprint.length} m sprinting`);
  // The pace eases in and out, and standing still is never a sprint.
  const b = createFootBody(0, 0, 0);
  stepFoot(b, DT, { move: { x: 0, z: 1 }, sprint: true }, flat());
  assert.ok(Math.hypot(b.vx, b.vz) < FOOT.walkSpeed + 0.2 && sprintOf(b) > 0);
  run(b, flat(), 1, { move: { x: 0, z: 1 }, sprint: true });
  assert.equal(sprintOf(b), 1);
  run(b, flat(), 1, { sprint: true });
  assert.equal(sprintOf(b), 0);
});
