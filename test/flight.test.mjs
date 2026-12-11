// Flies the helicopter through the logic layer with the engine's real rotorcraft model.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/engine.mjs';
import { pieceColliders, pieceRoofs, pieces } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { HELI, HELI_TUNING, heliControls, heliSpeed, heliWalls, parkHeli, stepHeli, surfaceUnder } from '../src/logic/flight.js';
import { angleDelta, flightInput, keysToFlight } from '../src/logic/input.js';
import * as L from '../src/logic/layout.js';
import { KINDS, createMountState, exitSpot, leaveBlock, pressMount, tickMount } from '../src/logic/mount.js';

const { createHelicopterFlightState3D, evaluateHelicopterFlightStep3D, getSceneKitPresetFacts3D } = await import('@holtjs/stage/entity');
const { computeKitShape3D, createProceduralCivicKitGeometry3D } = await import('@holtjs/stage/pbr3d');

const trees = L.scatterTrees(64).map((t) => ({ kind: 'circle', x: t.x, z: t.z, r: 0.45, top: t.height }));
// What an aircraft meets: the walls on the ground and the roofs over them (src/main.js gives it both).
const colliders = [...pieceColliders, ...pieceRoofs, ...trees];
/** The widest wall of the pagoda, and the top of its spire. */
const pagoda = pieceColliders.find((c) => c.piece === 'pagoda:0');
const pagodaTop = Math.max(...colliders.filter((c) => c.piece === 'pagoda:0').map((c) => c.top));
const collision = createCollisionWorld(colliders);
const env = { collision };
const DT = 1 / 60;
const heliPiece = pieces.find((p) => p.operable === 'heli');
const pad = colliders.find((c) => c.deck != null);

const parked = () =>
  createHelicopterFlightState3D({ x: heliPiece.x, y: heliPiece.y, z: heliPiece.z, yawRad: heliPiece.yaw, isGrounded: true });
const near = (s) => collision.query(s.x, s.z, HELI.radius + 1);

/** Step with a fixed input; returns the last step report. Asserts the invariants every frame. */
function fly(state, seconds, input, check = true) {
  let out;
  for (let t = 0; t < seconds; t += DT) {
    out = stepHeli(state, DT, typeof input === 'function' ? input(state) : input, env, evaluateHelicopterFlightStep3D);
    if (check) assertNotInside(state, out);
  }
  return out;
}

function assertNotInside(state, out) {
  assert.ok(state.y >= out.surface.floor - 1e-6, `below the floor: y=${state.y} floor=${out.surface.floor} (${out.surface.kind})`);
  assert.ok(state.y >= L.WORLD.waterY, 'under the sea surface');
  assert.ok(state.y >= L.groundHeight(state.x, state.z) - 1e-6 || L.overWater(state.x, state.z), 'under the terrain');
  for (const c of heliWalls(state.y, near(state))) {
    assert.ok(!createCollisionWorld([c]).blocked(state.x, state.z, HELI.radius - 0.05), `inside ${c.piece || 'a tree'} at y=${state.y.toFixed(2)}`);
  }
}

/** A simple pilot: turn toward the target, nose down while far, nose up to stop. */
function pilotTo(tx, tz, altitude) {
  return (s) => {
    const dx = tx - s.x;
    const dz = tz - s.z;
    const dist = Math.hypot(dx, dz);
    const err = angleDelta(s.yawRad, Math.atan2(dx, dz));
    const closing = (s.vx * dx + s.vz * dz) / Math.max(dist, 1e-6);
    const wanted = Math.min(14, dist * 0.45);
    return {
      // Positive turn is a right turn, which lowers the yaw angle.
      turn: Math.max(-1, Math.min(1, -err * 2)),
      forward: dist < 0.6 ? 0 : Math.max(-1, Math.min(1, (wanted - closing) * 0.35)) * (Math.abs(err) < 0.6 ? 1 : 0),
      climb: Math.max(-1, Math.min(1, (altitude - s.y) * 0.5)),
      bank: 0,
    };
  };
}

test('the helicopter starts landed on its rooftop pad, which is a landing deck', () => {
  assert.ok(heliPiece && pad, 'layout has an operable helicopter and a deck');
  assert.equal(pad.deck, heliPiece.y, 'skids sit on the deck');
  // The deck in the engine's own description of the pad: the highest part over the touchdown centre.
  const padPiece = pieces.find((p) => p.deck != null);
  const parts = computeKitShape3D(createProceduralCivicKitGeometry3D({ preset: padPiece.preset }), { scale: padPiece.s }).colliders;
  const over = parts.filter((c) => (c.shape === 'cylinder' ? c.radius > 1.2 : c.min[0] <= 0 && c.max[0] >= 0 && c.min[2] <= 0 && c.max[2] >= 0));
  const deckTop = Math.max(...over.map((c) => (c.shape === 'cylinder' ? c.center[1] + c.height : c.max[1])));
  assert.ok(Math.abs(deckTop * padPiece.s - padPiece.deck) < 0.02, `deck is at ${deckTop * padPiece.s}, table says ${padPiece.deck}`);
  // ... and the skids in the helicopter's: its lowest point is its origin.
  const skid = getSceneKitPresetFacts3D(heliPiece.kit, heliPiece.preset).baseY;
  assert.ok(Math.abs(skid * heliPiece.s) < 0.03, `skids are ${skid * heliPiece.s} m from the origin`);
  const s = surfaceUnder(heliPiece.x, heliPiece.z, heliPiece.y, near(heliPiece));
  assert.deepEqual(s, { floor: heliPiece.y, landable: true, kind: 'deck' });
  assert.equal(heliWalls(heliPiece.y, near(heliPiece)).filter((c) => createCollisionWorld([c]).blocked(heliPiece.x, heliPiece.z, HELI.radius)).length, 0);
  // Reachable from the street: the mount range for the pad covers a spot outside the building.
  const spot = exitSpot(heliPiece, (x, z) => !collision.blocked(x, z, 0.4), [3.2, 4.5, 6, 7.5, 9]);
  assert.ok(spot && Math.hypot(spot.x - heliPiece.x, spot.z - heliPiece.z) <= KINDS.heli.range + 4.6);
});

test('idle on the pad it stays put; hands-off in the air it hovers', () => {
  const s = parked();
  fly(s, 2, { climb: 0, forward: 1, turn: 1, bank: 1 });
  assert.ok(s.isGrounded);
  assert.ok(Math.hypot(s.x - heliPiece.x, s.z - heliPiece.z) < 1e-6 && s.y === heliPiece.y && s.yawRad === heliPiece.yaw);
  fly(s, 4, { climb: 1 });
  assert.ok(!s.isGrounded && s.y > heliPiece.y + 12, `climbed to ${s.y}`);
  const y = s.y;
  fly(s, 3, {});
  assert.ok(Math.abs(s.vy) < 0.15 && Math.abs(s.y - y) < 4, `hover drifted from ${y} to ${s.y} (vy ${s.vy})`);
});

test('controls: nose down flies forward, turn right turns right, bank slides sideways', () => {
  const s = createHelicopterFlightState3D({ x: 0, y: 30, z: 0, yawRad: 0 });
  fly(s, 3, { forward: 1 });
  assert.ok(s.vz > 6 && Math.abs(s.vx) < 0.2 && s.forwardTiltRad > 0.3, `vz=${s.vz}`);
  assert.ok(Math.abs(s.y - 30) < 2.5, `held altitude in forward flight: ${s.y}`);
  const top = createHelicopterFlightState3D({ x: 0, y: 30, z: -100, yawRad: 0 });
  fly(top, 10, { forward: 1 });
  assert.ok(heliSpeed(top) > 14 && heliSpeed(top) < 24, `cruise speed ${heliSpeed(top)}`);

  const t = createHelicopterFlightState3D({ x: 0, y: 30, z: 0, yawRad: 0 });
  fly(t, 1, { turn: 1 });
  assert.ok(t.yawRad < -0.8, 'a right turn lowers the yaw angle (toward -X from +Z)');

  const b = createHelicopterFlightState3D({ x: 0, y: 30, z: 0, yawRad: 0 });
  fly(b, 2, { bank: 1 });
  assert.ok(b.vx < -3, 'right of a +Z heading is -X');
  // Letting go of everything brings it to a hover, and a turn at speed takes the flight path with it.
  fly(top, 5, {});
  assert.ok(heliSpeed(top) < 1, `still drifting at ${heliSpeed(top)} m/s after 5 s hands-off`);
  const turn = createHelicopterFlightState3D({ x: 0, y: 30, z: -60, yawRad: 0 });
  fly(turn, 4, { forward: 1 });
  fly(turn, 3, (st) => ({ forward: 1, turn: st.yawRad > -Math.PI / 2 ? 1 : 0 }));
  assert.ok(turn.vx < -8 && Math.abs(turn.vz) < 4, `after a 90 degree right turn: vx=${turn.vx} vz=${turn.vz}`);
  assert.ok(Math.abs(turn.rightBankRad) < 0.41);
});

test('take off, climb, fly more than 100 m, land on the avenue, step out', () => {
  const s = parked();
  const mount = createMountState();
  let report = { surface: surfaceUnder(s.x, s.z, s.y, near(s)) };
  const thing = () => ({
    id: 'heli', kind: 'heli', x: s.x, z: s.z, yaw: s.yawRad, speed: heliSpeed(s), range: 9.2,
    grounded: s.isGrounded, landable: report.surface.landable,
  });
  const street = exitSpot(thing(), (x, z) => !collision.blocked(x, z, 0.4), [3.2, 4.5, 6, 7.5, 9]);
  assert.equal(pressMount(mount, street, [thing()]), 'mount');
  assert.equal(mount.mode, 'heli');
  tickMount(mount, 1);

  // Take off and climb above every roof in town.
  report = fly(s, 5, { climb: 1 });
  assert.ok(s.y > 20, `altitude ${s.y}`);
  assert.equal(leaveBlock(thing()), 'airborne');
  assert.equal(pressMount(mount, street, [thing()]), null);

  // Cross the town to the avenue south of the junction.
  const target = { x: 0, z: 30 };
  const start = { x: s.x, z: s.z };
  assert.ok(Math.hypot(target.x - start.x, target.z - start.z) > 100);
  let flown = 0;
  let last = { x: s.x, z: s.z };
  const cruise = pilotTo(target.x, target.z, 28);
  for (let t = 0; t < 40; t += DT) {
    report = stepHeli(s, DT, cruise(s), env, evaluateHelicopterFlightStep3D);
    assertNotInside(s, report);
    flown += Math.hypot(s.x - last.x, s.z - last.z);
    last = { x: s.x, z: s.z };
    if (Math.hypot(target.x - s.x, target.z - s.z) < 1.5 && heliSpeed(s) < 0.8) break;
  }
  assert.ok(flown > 100, `flew ${flown} m`);
  assert.ok(Math.hypot(target.x - s.x, target.z - s.z) < 3, `arrived within ${Math.hypot(target.x - s.x, target.z - s.z)} m`);

  // Descend and land.
  const hold = pilotTo(target.x, target.z, 0);
  let touchdownSink = 0;
  for (let t = 0; t < 30 && !s.isGrounded; t += DT) {
    const input = hold(s);
    touchdownSink = -s.vy;
    report = stepHeli(s, DT, { ...input, climb: -1 }, env, evaluateHelicopterFlightStep3D);
    assertNotInside(s, report);
  }
  assert.ok(s.isGrounded, `landed (y=${s.y})`);
  assert.ok(touchdownSink < 2, `touched down at ${touchdownSink} m/s`);
  assert.equal(s.y, 0);
  report = fly(s, 1.5, {});
  assert.equal(report.surface.kind, 'ground');
  assert.ok(heliSpeed(s) < 0.1);

  // Step out beside it.
  assert.equal(leaveBlock(thing()), null);
  assert.equal(pressMount(mount, street, [thing()]), 'dismount');
  assert.equal(mount.mode, 'foot');
  parkHeli(s);
  const spot = exitSpot(thing(), (x, z) => !collision.blocked(x, z, 0.4) && Math.hypot(x - s.x, z - s.z) > 2.6, [3.2, 4.5, 6]);
  assert.ok(spot && Math.hypot(spot.x - s.x, spot.z - s.z) < 5);
});

test('it reaches every corner of the town and the harbour, and stops at the edge of the world', () => {
  const s = createHelicopterFlightState3D({ x: 0, y: 40, z: 0, yawRad: 0 });
  for (const [x, z] of [[-90, -90], [90, -90], [90, 100], [-90, 100]]) {
    fly(s, 30, pilotTo(x, z, 40));
    assert.ok(Math.hypot(s.x - x, s.z - z) < 6, `reached ${x},${z}: at ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
  }
  fly(s, 40, pilotTo(-400, 400, 40));
  assert.ok(s.x >= -L.WORLD.flightHalf - 1e-6 && s.z <= L.WORLD.flightSouth + 1e-6);
  fly(s, 12, { climb: 1 });
  assert.ok(s.y < HELI.ceiling + 3, `ceiling: ${s.y}`);
});

test('over water it can hover low but never lands or sinks', () => {
  const s = createHelicopterFlightState3D({ x: 5, y: 15, z: 95, yawRad: 0 });
  const report = fly(s, 12, { climb: -1 });
  assert.equal(report.surface.kind, 'water');
  assert.ok(!s.isGrounded, 'not landed on the sea');
  assert.ok(s.y > L.WORLD.waterY + 0.8 && s.y < L.WORLD.waterY + 2, `hovering at ${s.y}`);
  assert.equal(leaveBlock({ kind: 'heli', grounded: s.isGrounded, landable: report.surface.landable, speed: 0 }), 'airborne');
  // Low flight from the sea toward the quay climbs onto the land instead of going under it.
  fly(s, 12, pilotTo(5, 40, 0.5));
  assert.ok(s.z < 62);
});

test('descending onto a building stops above its roof; a slope is no landing ground either', () => {
  const s = createHelicopterFlightState3D({ x: pagoda.x, y: pagodaTop + 12, z: pagoda.z, yawRad: 0 });
  const report = fly(s, 12, { climb: -1 });
  assert.equal(report.surface.kind, 'roof');
  assert.ok(!report.surface.landable && !s.isGrounded);
  assert.ok(s.y >= pagodaTop + HELI.cushion - 0.4, `stopped at ${s.y}, roof at ${pagodaTop}`);

  const hill = createHelicopterFlightState3D({ x: -68 + 12, y: 20, z: -68, yawRad: 0 }); // the side of the observatory mound
  const slope = fly(hill, 12, { climb: -1 });
  assert.equal(slope.surface.kind, 'slope');
  assert.ok(!hill.isGrounded && hill.y > L.groundHeight(hill.x, hill.z) + 0.5);
});

test('flying low into a building is stopped by its wall; flying over it is not', () => {
  const low = createHelicopterFlightState3D({ x: pagoda.x - 25, y: 4, z: pagoda.z, yawRad: Math.PI / 2 });
  const hit = fly(low, 8, (st) => ({ forward: 1, climb: (4 - st.y) * 0.5 }));
  assert.ok(low.x < pagoda.x - pagoda.hx * 0.5, `stopped at x=${low.x} (wall at ${pagoda.x - pagoda.hx})`);
  assert.ok(hit.hits > 0 && heliSpeed(low) < 1);
  const high = createHelicopterFlightState3D({ x: pagoda.x - 25, y: pagodaTop + 6, z: pagoda.z, yawRad: Math.PI / 2 });
  fly(high, 8, (st) => ({ forward: 1, climb: (pagodaTop + 6 - st.y) * 0.5 }));
  assert.ok(high.x > pagoda.x + 10, 'passed over the roof');
});

test('it can return to the rooftop pad and land there, but not hang half off the edge', () => {
  const s = createHelicopterFlightState3D({ x: pad.x + 30, y: 20, z: pad.z, yawRad: 0 });
  fly(s, 25, pilotTo(pad.x, pad.z, 12));
  const report = fly(s, 14, (st) => ({ ...pilotTo(pad.x, pad.z, 0)(st), climb: -1 }));
  assert.equal(report.surface.kind, 'deck');
  assert.ok(s.isGrounded && s.y === pad.deck, `on the deck: y=${s.y}`);
  const edge = surfaceUnder(pad.x + pad.hx - 0.2, pad.z, pad.deck + 1, [pad]);
  assert.deepEqual(edge, { floor: pad.deck, landable: false, kind: 'roof' });
  // A parked car underneath is no landing spot.
  const car = { kind: 'circle', x: 0, z: 30, r: 0.92, top: 1.6 };
  assert.equal(surfaceUnder(0.5, 30, 6, [car]).landable, false);
  assert.equal(surfaceUnder(0.5, 30, 6, [car]).floor, 1.6);
});

test('pilot input mapping', () => {
  assert.deepEqual(keysToFlight(new Set(['Space', 'KeyC'])), { climb: 1, bank: 1 });
  assert.deepEqual(keysToFlight(new Set(['ShiftRight', 'KeyZ'])), { climb: -1, bank: -1 });
  assert.deepEqual(keysToFlight(new Set(['Space', 'ShiftLeft'])), { climb: 0, bank: 0 });
  assert.deepEqual(flightInput({ x: 0.5, y: -1 }, { climb: 1, bank: 0 }, -1), { climb: -1, forward: -1, turn: 0.5, bank: 0 });
  // Grounded and not climbing: rotor at idle, cyclic and pedals neutral.
  const idle = heliControls({ ...createHelicopterFlightState3D(), isGrounded: true }, { forward: 1, turn: 1 }, { floor: 0, landable: true });
  assert.deepEqual(idle, { collective01: HELI.idleCollective, cyclicForward: 0, cyclicRight: 0, pedalYaw: 0 });
  assert.ok(HELI_TUNING.maxThrustAccel > HELI_TUNING.gravity);
});

test('the rotors: power comes up when flown and runs down after; the angle advances with power, the tail rotor faster', async () => {
  const { ROTOR, rotorPowerAfter, spinRotor } = await import('../src/logic/flight.js');
  let power = 0;
  let angle = 1;
  let tail = 1;
  // Parked, nothing turns.
  for (let i = 0; i < 60; i++) {
    power = rotorPowerAfter(power, 1 / 60, false, true);
    angle = spinRotor(angle, power, 1 / 60);
  }
  assert.equal(power, 0);
  assert.equal(angle, 1);
  // Flown on the ground it idles; in the air it comes up to full power.
  for (let i = 0; i < 300; i++) power = rotorPowerAfter(power, 1 / 60, true, true);
  assert.ok(Math.abs(power - ROTOR.idle) < 0.01);
  let turned = 0;
  let tailTurned = 0;
  for (let i = 0; i < 300; i++) {
    power = rotorPowerAfter(power, 1 / 60, true, false);
    const a = spinRotor(angle, power, 1 / 60);
    const t = spinRotor(tail, power, 1 / 60, ROTOR.tailRatio);
    assert.ok(a >= 0 && a < Math.PI * 2 && t >= 0 && t < Math.PI * 2);
    turned += (a - angle + Math.PI * 2) % (Math.PI * 2);
    tailTurned += (t - tail + Math.PI * 2) % (Math.PI * 2);
    angle = a;
    tail = t;
  }
  assert.ok(power > 0.99);
  assert.ok(turned > ROTOR.rate * 4 && turned < ROTOR.rate * 5, `about five seconds at up to ${ROTOR.rate} rad/s: ${turned}`);
  assert.ok(Math.abs(tailTurned / turned - ROTOR.tailRatio) < 0.01);
  // A step at 60 frames a second is well under a quarter turn: four blades do not strobe.
  assert.ok(ROTOR.rate / 60 < Math.PI / 4 && (ROTOR.rate * ROTOR.tailRatio) / 60 < Math.PI / 4);
  // Left alone it runs down slowly; a wreck's stops even while someone sits in it.
  const before = power;
  for (let i = 0; i < 60; i++) power = rotorPowerAfter(power, 1 / 60, false, true);
  assert.ok(power < before && power > 0.3, `still turning a second after: ${power}`);
  for (let i = 0; i < 1200; i++) power = rotorPowerAfter(power, 1 / 60, true, false, true);
  assert.ok(power < 0.01);
  assert.equal(spinRotor(2, power, 1 / 60), 2, 'and then it stands still');
});
