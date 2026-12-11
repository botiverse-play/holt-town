// The street traffic as real cars. First the decisions by themselves (src/logic/traffic.js): where the
// lanes run, how a body with two axles follows a point on one, what a driver does about things in the
// way and after a knock, where a replacement may appear. Then the same in a real engine scene on the
// software backend, with the engine's traffic network running (src/traffic.js): cars built by the one
// factory, struck, wrecked, cleared away, taken over by the player and replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestScene } from './helpers/engine.mjs';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { DAMAGE, STAGE } from '../src/logic/damage.js';
import { CAR_CIRCLES, CAR_FIT, parkCar, stepCar } from '../src/logic/drive.js';
import * as L from '../src/logic/layout.js';
import {
  TRAFFIC, backOnLane, corridorGap, createDriver, createFollow, createRoute, easeOffset, isDriven, knockDriver, lanePose,
  nearestLane, outOfSight, pickSpawn, placeFollow, planAhead, projectOnLane, recoverStick, routePose, speedForGap, stepFollow,
  takeOver, tickDriver,
} from '../src/logic/traffic.js';

const E = await import('@holtjs/stage/entity');
const { createCar, driveCar, carBlockers, settleParkedCar } = await import('../src/car.js');
const { createAmbient } = await import('../src/ambient.js');
const { createKnocks } = await import('../src/knocks.js');
const { createWrecks } = await import('../src/wrecks.js');

const DT = 1 / 60;
const route = createRoute(L.TRAFFIC_LANES);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// --- the lanes ------------------------------------------------------------------------------------

test('a lane is measured the way the engine measures it, and runs on into the next one', () => {
  for (const lane of route.lanes) assert.ok(Math.abs(lane.length - L.polylineLength(lane.points)) < 1e-9);
  const first = route.byId.get('north-in');
  const a = lanePose(first, 0);
  assert.deepEqual([a.x, a.z], first.points[0]);
  assert.ok(Math.abs(wrap(a.yaw - Math.PI)) < 1e-9, 'northbound: toward -Z');
  // Past the end of a lane the route is the lane after it.
  const over = routePose(route, 'north-in', first.length + 3);
  const next = lanePose(route.byId.get('west-loop'), 3);
  assert.equal(over.laneId, 'west-loop');
  assert.ok(Math.abs(over.dist - 3) < 1e-9);
  assert.deepEqual([over.x, over.z, over.yaw], [next.x, next.z, next.yaw]);
  // The loop closes: every lane leads on, and the end of each is the start of the next.
  for (const lane of route.lanes) {
    const end = lanePose(lane, lane.length);
    const start = lanePose(route.byId.get(lane.next[0]), 0);
    assert.ok(Math.hypot(end.x - start.x, end.z - start.z) < 1e-6, `${lane.id} -> ${lane.next[0]}`);
  }
});

test('a point is found on its lane again: how far along, and how far to which side', () => {
  const lane = route.byId.get('east-loop');
  for (const s of [5, 40, 61.3, 120]) {
    const p = lanePose(lane, s);
    // Two metres to the left of the lane.
    const q = projectOnLane(lane, p.x + Math.cos(p.yaw) * 2, p.z - Math.sin(p.yaw) * 2);
    assert.ok(Math.abs(q.lateral - 2) < 0.25 && q.gap < 2.01, `left of the lane at ${s}: ${q.lateral}`);
    assert.ok(Math.abs(q.dist - s) < 1.5, `at ${s} m: ${q.dist}`);
    const r = projectOnLane(lane, p.x - Math.cos(p.yaw) * 1.5, p.z + Math.sin(p.yaw) * 1.5);
    assert.ok(r.lateral < -1.2, 'right of it');
  }
  assert.equal(nearestLane(route, 30, 1).laneId, 'east-loop');
  assert.equal(nearestLane(route, -30, 1).laneId, 'west-loop');
  assert.equal(nearestLane(route, 1, 30).laneId, 'north-in');
});

// --- a car following its lane ---------------------------------------------------------------------

test('wheels roll exactly as far as the car goes: one turn for every circumference', () => {
  for (const speed of [1.5, 7.5, 12]) {
    const f = placeFollow(createFollow(), 0, 0, 0);
    let z = f.fz;
    for (let i = 0; i < 240; i++) stepFollow(f, 0, (z += speed * DT), DT);
    const gone = speed * 240 * DT;
    assert.ok(Math.abs(f.spin * CAR_FIT.wheelRadius - gone) < 1e-6, `${speed} m/s: rolled ${f.spin * CAR_FIT.wheelRadius} of ${gone} m`);
    assert.ok(Math.abs(f.speed - speed) < 1e-6);
    // The roll rate is the speed over the wheel's radius.
    assert.ok(Math.abs(f.speed / CAR_FIT.wheelRadius - speed / CAR_FIT.wheelRadius) < 1e-5);
    assert.ok(Math.abs(f.steer) < 1e-9 && Math.abs(f.roll) < 1e-9 && Math.abs(f.z - (z - CAR_FIT.wheelbase / 2)) < 1e-9, 'straight on');
  }
  // Standing still nothing turns.
  const f = placeFollow(createFollow(), 3, 4, 1, 2);
  stepFollow(f, f.fx, f.fz, DT);
  assert.deepEqual([f.spin, f.speed, f.yaw], [2, 0, 1]);
});

test('front wheels steer into a bend by what its radius asks, and the body leans out of it', () => {
  for (const [radius, turn] of [[9, 1], [9, -1], [20, 1], [6, -1]]) {
    const f = placeFollow(createFollow(), 0, 0, 0);
    // The front axle goes round a circle: `turn` +1 is to the left (yaw grows), -1 to the right.
    const cx = f.fx + turn * radius;
    const speed = 6;
    let a = 0;
    for (let i = 0; i < 600; i++) {
      a += (speed / radius) * DT;
      stepFollow(f, cx - turn * radius * Math.cos(a), CAR_FIT.wheelbase / 2 + radius * Math.sin(a), DT);
    }
    const expected = turn * Math.asin(CAR_FIT.wheelbase / radius);
    assert.ok(Math.abs(f.steer - expected) < 0.012, `radius ${radius}, ${turn > 0 ? 'left' : 'right'}: wheels at ${f.steer}, the bend asks ${expected}`);
    // Tighter bend, more lock.
    assert.equal(Math.sign(f.steer), turn);
    assert.ok(Math.abs(Math.abs(f.yawRate) - speed / radius) < 0.02, `turning at ${f.yawRate} rad/s`);
    assert.equal(Math.sign(f.yawRate), turn);
    // The rear axle cuts inside: the car goes a little slower than its front axle.
    assert.ok(f.speed < speed && f.speed > speed * 0.85);
    // Lean as the engine's car model has it: lateral g times 0.085 rad.
    assert.ok(Math.abs(f.roll - ((f.speed * f.yawRate) / 9.81) * 0.085) < 0.002, `roll ${f.roll}`);
  }
  const tight = Math.asin(CAR_FIT.wheelbase / 6);
  const wide = Math.asin(CAR_FIT.wheelbase / 20);
  assert.ok(tight > 2.5 * wide);
});

test('braking dips the nose, pulling away lifts it', () => {
  const f = placeFollow(createFollow(), 0, 0, 0);
  let z = f.fz;
  for (let i = 0; i < 60; i++) stepFollow(f, 0, (z += 5 * DT), DT, -4);
  assert.ok(f.pitch > 0.015, `nose down under braking: ${f.pitch}`);
  for (let i = 0; i < 60; i++) stepFollow(f, 0, (z += 5 * DT), DT, 3);
  assert.ok(f.pitch < -0.01, `nose up under power: ${f.pitch}`);
});

test('round the whole loop: the body turns smoothly, stays by its lane, and the wheels only steer in the bends', () => {
  const f = createFollow();
  const p = routePose(route, 'north-in', CAR_FIT.wheelbase / 2);
  placeFollow(f, p.x - Math.sin(p.yaw) * (CAR_FIT.wheelbase / 2), p.z - Math.cos(p.yaw) * (CAR_FIT.wheelbase / 2), p.yaw);
  const total = route.lanes.reduce((n, lane) => n + lane.length, 0);
  let s = CAR_FIT.wheelbase / 2;
  let maxSteer = 0;
  let straightSteer = 0;
  const probe = {};
  for (; s < total; s += 7 * DT) {
    routePose(route, 'north-in', s, p);
    const before = f.yaw;
    stepFollow(f, p.x, p.z, DT);
    assert.ok(Math.abs(wrap(f.yaw - before)) < 0.03, `the body swings ${wrap(f.yaw - before)} rad in a frame at ${s} m`);
    assert.ok(nearestLane(route, f.x, f.z, probe).gap < 0.6, `the middle is ${probe.gap} m off the lane at ${s} m`);
    maxSteer = Math.max(maxSteer, Math.abs(f.steer));
    // Well into a straight: 20 m after the start of the east-west one.
    if (p.laneId === 'east-loop' && p.dist > 20 && p.dist < 40) straightSteer = Math.max(straightSteer, Math.abs(f.steer));
  }
  assert.ok(maxSteer > 0.3 && maxSteer < 0.62, `most lock ${maxSteer} rad`);
  assert.ok(straightSteer < 0.01, `on the straight ${straightSteer} rad`);
  assert.ok(Math.abs(f.spin * CAR_FIT.wheelRadius - (total - CAR_FIT.wheelbase / 2)) < total * 0.02, 'the wheels rolled the length of the loop');
});

// --- what the network does not see ------------------------------------------------------------------

/** A parked car's three circles at a place on a lane, `side` metres left of it, turned by `turn`. */
function carOn(laneId, dist, side = 0, turn = 0) {
  const p = routePose(route, laneId, dist);
  const x = p.x + Math.cos(p.yaw) * side;
  const z = p.z - Math.sin(p.yaw) * side;
  return CAR_CIRCLES.map(([o, r]) => ({ x: x + Math.sin(p.yaw + turn) * o, z: z + Math.cos(p.yaw + turn) * o, r }));
}

test('the faster a driver goes, the more free road they need: they can always stop short', () => {
  assert.equal(speedForGap(Infinity), TRAFFIC.cruise);
  assert.equal(speedForGap(TRAFFIC.stopMargin), 0);
  assert.equal(speedForGap(1), 0);
  let last = 0;
  for (let gap = TRAFFIC.stopMargin + 0.5; gap < 20; gap += 0.5) {
    const v = speedForGap(gap);
    assert.ok(v >= last && v <= TRAFFIC.cruise);
    // Braking from v at the driver's rate stops within the gap less the margin.
    assert.ok((v * v) / (2 * TRAFFIC.brake) <= gap - TRAFFIC.stopMargin + 1e-9);
    last = v;
  }
  assert.equal(last, TRAFFIC.cruise);
});

test('an open road: full speed, on the lane; a car parked in the lane: seen in time, and driven around', () => {
  const open = { ...planAhead(route, 'east-loop', 20, 0, 0, [], null) };
  assert.deepEqual(open, { target: 0, gap: Infinity, speed: TRAFFIC.cruise });
  const parked = carOn('east-loop', 34);
  // Its tail is 14 m - 2.15 m - 2.15 m ahead of the nose.
  const gap = corridorGap(route, 'east-loop', 20, 0, 0, parked);
  assert.ok(gap > 7 && gap < 9.7, `seen ${gap} m ahead`);
  const far = corridorGap(route, 'east-loop', 2, 0, 0, parked);
  assert.equal(far, Infinity, 'not yet in view from 32 m');
  const plan = { ...planAhead(route, 'east-loop', 20, 0, 0, parked, () => true) };
  assert.ok(Math.abs(plan.target) >= 2.4, 'pulls out');
  assert.equal(plan.gap, Infinity);
  assert.ok(plan.speed <= TRAFFIC.passSpeed, 'and passes slowly');
  // Passing: stays out while it is alongside, pulls back in once it is past.
  let off = 0;
  let target = 0;
  let closest = Infinity;
  const p = {};
  for (let s = 20; s < 60; s += 0.1) {
    const now = planAhead(route, 'east-loop', s, off, target, parked, () => true);
    assert.ok(now.speed > 0, `never stuck (at ${s} m)`);
    target = now.target;
    off = easeOffset(off, target, 0.1);
    routePose(route, 'east-loop', s, p);
    for (const c of parked) closest = Math.min(closest, Math.hypot(c.x - (p.x + Math.cos(p.yaw) * off), c.z - (p.z - Math.sin(p.yaw) * off)) - c.r);
  }
  assert.ok(closest > 0.95, `passed ${closest} m clear of it`);
  assert.equal(target, 0);
  assert.equal(off, 0, 'back on the lane');
});

test('no way round: the driver slows, stops short, and waits; the road clears and they go', () => {
  const parked = carOn('east-loop', 34);
  const walled = () => false; // nowhere to go beside the lane
  let s = 10;
  let v = TRAFFIC.cruise;
  for (let t = 0; t < 12; t += DT) {
    const plan = planAhead(route, 'east-loop', s, 0, 0, parked, walled);
    assert.equal(plan.target, 0);
    v = Math.min(plan.speed, v + 3 * DT);
    s += v * DT;
  }
  assert.equal(v, 0);
  const nose = s + CAR_FIT.length / 2;
  const tail = 34 - CAR_FIT.length / 2;
  assert.ok(tail - nose > 1.5 && tail - nose < TRAFFIC.stopMargin + 1.2, `stopped ${tail - nose} m behind it`);
  assert.equal(planAhead(route, 'east-loop', s, 0, 0, [], walled).speed, TRAFFIC.cruise);
  // Something across the whole road is not driven around either.
  const across = [...carOn('east-loop', 34, 0, Math.PI / 2), ...carOn('east-loop', 34, 3.2, Math.PI / 2), ...carOn('east-loop', 34, -3.2, Math.PI / 2)];
  const blocked = { ...planAhead(route, 'east-loop', 24, 0, 0, across, () => true) };
  assert.equal(blocked.target, 0);
  assert.ok(blocked.gap < 8 && blocked.speed < TRAFFIC.cruise, `slowing for it: ${blocked.speed} m/s`);
  assert.equal(planAhead(route, 'east-loop', 28, 0, 0, across, () => true).speed, 0, 'and stopped by the time it is close');
});

// --- the driver -----------------------------------------------------------------------------------

test('a driver who is hit: out of control while the car slides, sits a moment, drives back, is traffic again', () => {
  const d = createDriver();
  assert.equal(isDriven(d), true);
  assert.equal(knockDriver(d), true, 'that took it off the network');
  assert.equal(d.mode, 'knocked');
  const sound = { moving: true, wrecked: false, stage: STAGE.light, onLane: false };
  for (let i = 0; i < 30; i++) assert.equal(tickDriver(d, DT, sound), null, 'still sliding');
  assert.equal(tickDriver(d, DT, { ...sound, moving: false }), 'waiting');
  let t = 0;
  let next = null;
  for (; t < 10 && !next; t += DT) next = tickDriver(d, DT, { ...sound, moving: false });
  assert.equal(next, 'recovering');
  assert.ok(Math.abs(t - TRAFFIC.waitSec) < 0.05, `waited ${t} s`);
  assert.equal(isDriven(d), true, 'still counts as traffic all the while');
  // Hit again while driving back: it starts over.
  assert.equal(knockDriver(d), false, 'it was not on the network');
  assert.equal(d.mode, 'knocked');
  tickDriver(d, DT, { ...sound, moving: false });
  for (let i = 0; i < 60 * 3; i++) tickDriver(d, DT, { ...sound, moving: false });
  assert.equal(d.mode, 'recovering');
  assert.equal(tickDriver(d, DT, { ...sound, moving: false, onLane: true }), 'lane');
});

test('a driver gives up a car that barely runs or cannot get back; a burnt-out car has no driver', () => {
  const heavy = createDriver();
  knockDriver(heavy);
  const facts = { moving: false, wrecked: false, stage: STAGE.heavy, onLane: false };
  let last = null;
  for (let i = 0; i < 60 * 4; i++) last = tickDriver(heavy, DT, facts) || last;
  assert.equal(last, 'stalled');
  assert.equal(isDriven(heavy), false);
  assert.equal(knockDriver(heavy), false);
  assert.equal(heavy.mode, 'stalled', 'hitting it again changes nothing');

  const lost = createDriver();
  knockDriver(lost);
  const light = { ...facts, stage: STAGE.sound };
  let t = 0;
  for (; t < 60 && lost.mode !== 'stalled'; t += DT) tickDriver(lost, DT, light);
  assert.ok(Math.abs(t - (TRAFFIC.waitSec + TRAFFIC.recoverSec)) < 0.1, `gave up after ${t} s`);

  for (const mode of ['knocked', 'waiting', 'recovering']) {
    const d = createDriver();
    d.mode = mode;
    assert.equal(tickDriver(d, DT, { ...light, wrecked: true }), 'wreck');
    assert.equal(isDriven(d), false);
  }
});

test('the player takes a car: its driver is gone for good, and the town is owed one', () => {
  for (const mode of ['lane', 'knocked', 'waiting', 'recovering']) {
    const d = createDriver();
    d.mode = mode;
    assert.equal(takeOver(d), true, `${mode}: a traffic car less`);
    assert.equal(d.mode, 'free');
    assert.equal(isDriven(d), false);
    assert.equal(tickDriver(d, 5, { moving: false, wrecked: false, stage: 0, onLane: true }), null, 'nothing brings it back');
    assert.equal(knockDriver(d), false);
    assert.equal(d.mode, 'free');
  }
  const stalled = createDriver();
  stalled.mode = 'stalled';
  assert.equal(takeOver(stalled), false, 'that one was already counted out');
  assert.equal(takeOver(createDriver()) && true, true);
});

test('driving back with the real car model: from beside the lane, from across it, and from facing the wrong way', () => {
  const lane = route.byId.get('east-loop');
  const env = { collision: createCollisionWorld([]), blockers: [], groundAt: () => 0 };
  const at = lanePose(lane, 25);
  for (const [side, turn] of [[2.5, 0.3], [-3.5, -1.2], [4, 2.9], [0.5, Math.PI], [-6, 1.7]]) {
    const s = E.createBicycleDriftState3D({ x: at.x + Math.cos(at.yaw) * side, z: at.z - Math.sin(at.yaw) * side, yawRad: at.yaw + turn });
    const d = createDriver();
    d.mode = 'recovering';
    const spot = {};
    const aim = {};
    let t = 0;
    let top = 0;
    let backed = false;
    for (; t < TRAFFIC.recoverSec; t += DT) {
      const fx = s.x + Math.sin(s.yawRad) * (CAR_FIT.wheelbase / 2);
      const fz = s.z + Math.cos(s.yawRad) * (CAR_FIT.wheelbase / 2);
      projectOnLane(lane, fx, fz, spot);
      if (backOnLane(spot.lateral, s.yawRad - spot.yaw) && s.forwardSpeed > -0.3) break;
      routePose(route, lane.id, spot.dist + TRAFFIC.recoverAim, aim);
      stepCar(s, DT, recoverStick(d, s.x, s.z, s.yawRad, s.forwardSpeed, aim.x, aim.z), env, E.evaluateBicycleDriftStep3D);
      top = Math.max(top, Math.abs(s.forwardSpeed));
      backed = backed || s.forwardSpeed < -0.5;
    }
    assert.ok(t < TRAFFIC.recoverSec, `${side} m off, turned ${turn}: not back after ${t} s (now ${spot.lateral} m off, ${wrap(s.yawRad - spot.yaw)} rad)`);
    assert.ok(top < TRAFFIC.recoverSpeed + 1.2, `at no more than a crawl: ${top} m/s`);
    assert.equal(backed, Math.abs(turn) > 2, 'backs round only when the lane is behind it');
  }
});

// --- replacements ---------------------------------------------------------------------------------

test('out of sight is far away, or behind the viewer and not close', () => {
  const north = { x: 0, z: 0, dx: 0, dz: -1 };
  assert.equal(outOfSight(0, -TRAFFIC.far - 1, north), true, 'far ahead');
  assert.equal(outOfSight(0, -40, north), false, 'ahead');
  assert.equal(outOfSight(30, -30, north), false, 'ahead and to the side');
  assert.equal(outOfSight(0, 40, north), true, 'behind');
  assert.equal(outOfSight(0, TRAFFIC.near - 1, north), false, 'behind, but close enough to hear');
  assert.equal(outOfSight(45, 5, north), true, 'off to the side, out of the picture');
  // Which way they look is unknown: only distance counts.
  assert.equal(outOfSight(0, 40, { x: 0, z: 0, dx: 0, dz: 0 }), false);
  assert.equal(outOfSight(0, 70, { x: 0, z: 0, dx: 0, dz: 0 }), true);
});

test('a replacement joins a lane where nobody is looking and nothing stands', () => {
  for (const viewer of [{ x: 0, z: 0, dx: 0, dz: -1 }, { x: -52, z: -52, dx: 1, dz: 1 }, { x: 40, z: 60, dx: -1, dz: 0 }, { x: 0, z: 30, dx: 0, dz: 0 }]) {
    const spot = pickSpawn(route, [], viewer);
    assert.ok(spot, 'somewhere');
    assert.equal(outOfSight(spot.x, spot.z, viewer), true);
    const lane = route.byId.get(spot.laneId);
    const at = lanePose(lane, spot.dist);
    assert.deepEqual([spot.x, spot.z, spot.yaw], [at.x, at.z, at.yaw], 'on the lane, facing along it');
    // A car standing right there: somewhere else, clear of it.
    const other = pickSpawn(route, [spot], viewer);
    assert.ok(other && Math.hypot(other.x - spot.x, other.z - spot.z) >= TRAFFIC.spawnGap);
  }
  // Every place taken: not now.
  const everywhere = [];
  for (const lane of route.lanes) for (let s = 0; s <= lane.length; s += 5) everywhere.push(lanePose(lane, s, {}));
  assert.equal(pickSpawn(route, everywhere, { x: 0, z: 0, dx: 0, dz: -1 }), null);
  // Which way they look is not known: only what is far is hidden.
  const seen = pickSpawn(route, [], { x: 0, z: 0, dx: 0, dz: 0 });
  assert.ok(seen && Math.hypot(seen.x, seen.z) >= TRAFFIC.far);
  // Behind their back is better than far in front of them.
  const south = { x: 0, z: -40, dx: 0, dz: 1 };
  const hidden = pickSpawn(route, [], south);
  assert.ok(Math.hypot(hidden.x - south.x, hidden.z - south.z) < TRAFFIC.far, 'not merely far away');
  assert.ok(hidden.z < south.z + 30, `out of the picture: ${hidden.x}, ${hidden.z}`);
});

// --- the town -------------------------------------------------------------------------------------

const collision = createCollisionWorld(pieceColliders);
const { engine, scene } = await createTestScene();
// One parked car of the player's, far from the loop.
const cars = [createCar(scene, { id: 'car-a', style: 'hatch', color: 0xc0392b, x: 70, z: 70, yaw: 0 })];
const heli = {
  id: 'heli',
  state: E.createHelicopterFlightState3D({ x: -60, y: 12, z: -40, yawRad: 0, isGrounded: true }),
  comp: { primaryMaterial: {}, accentMaterial: {}, setMaterials() {} },
  collision,
  surface: { kind: 'deck', floor: 12, landable: true },
  home: { x: -60, y: 12, z: -40, yaw: 0 },
  contact: { impact: 0, nx: 0, nz: 0, landing: 0 },
  wrecked: false,
  keel: 0,
  rotorPower: 0,
  height: 0,
};
const wrecks = createWrecks(scene, { cars, heli, collision, groundAt: L.standHeight });
const ambient = createAmbient(scene, { colliders: pieceColliders, signalMaterials: { NS: [], EW: [] } }, { cars, collision, wrecks });
const knocks = createKnocks(scene, { ambient, cars, collision, groundAt: L.standHeight, wrecks });
const traffic = ambient.traffic;
const [mine] = cars;
const player = { x: 70, y: 0, z: 66 };
const mount = { id: null, mode: 'foot' };
/** Where the camera is: null = at the player, looking nowhere (then only distance hides things). */
let eye = null;

/** One frame in the order src/main.js runs it. `car`: the one being driven, or null for on foot. */
function frame(car, stick = { x: 0, y: 0 }) {
  if (car) {
    const parked = cars.filter((c) => c !== car).flatMap((c) => carBlockers(c).map((b) => ({ ...b })));
    driveCar(car, DT, stick, collision, [...ambient.blockers, ...parked], 0);
    knocks.shunt(car);
    player.x = car.state.x;
    player.y = car.state.y;
    player.z = car.state.z;
  }
  mount.id = car ? car.id : null;
  mount.mode = car ? 'car' : 'foot';
  wrecks.update(DT, player, mount);
  for (const c of cars) {
    if (c.lane) continue;
    if (c !== car && !c.shoved && !c.moving && ambient.vehicles.some((b) => Math.hypot(b.x - c.state.x, b.z - c.state.z) < b.r + 3.2)) settleParkedCar(c, collision, ambient.vehicles);
  }
  engine.update(DT);
  ambient.update(DT, { player, mode: mount.mode, mountId: mount.id, eye });
  knocks.update(DT, player, car, !car);
}

function put(car, x, z, yaw, v) {
  const s = car.state;
  s.x = x;
  s.z = z;
  s.yawRad = yaw;
  s.vx = Math.sin(yaw) * v;
  s.vz = Math.cos(yaw) * v;
  s.forwardSpeed = v;
  s.yawRateRadPerSec = 0;
  s.lateralSlipSpeed = 0;
}

/** How far apart two cars' bodies are (their circles): negative when they overlap. */
function clearance(a, b) {
  let least = Infinity;
  for (const p of carBlockers(a).map((c) => ({ ...c }))) for (const q of carBlockers(b)) least = Math.min(least, Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r);
  return least;
}

const offLane = (car) => nearestLane(route, car.state.x, car.state.z).gap;
const PARTS = ['bumperF', 'bumperR', 'mirrorL', 'mirrorR', 'hood', 'boot', 'doorL', 'doorR', 'glass'];

test('every traffic car is one of the town\'s cars, built by the factory the parked ones come from', () => {
  assert.equal(traffic.fleet.length, L.TRAFFIC_CARS.length);
  assert.deepEqual(traffic.counts(), { driven: 6, lane: 6, left: 0, garage: 0 });
  const styles = new Set();
  const roofs = new Set();
  for (const car of traffic.fleet) {
    assert.ok(cars.includes(car), 'in the same list');
    assert.deepEqual(Object.keys(car.parts).sort(), Object.keys(mine.parts).sort(), 'the same parts to lose');
    assert.equal(car.wheels.length, 4);
    assert.ok(car.lower.vertices.length > 100 && car.lower !== mine.lower, 'its own body to dent');
    assert.ok(car.damage && car.damage.stage === STAGE.sound && car.glassFragments.length > 4, 'it can be damaged');
    assert.equal(car.pushers.length, 3, 'it pushes cones and crates about');
    assert.ok(car.ai.agent instanceof E.TrafficAgent3D && traffic.network.agents.includes(car.ai.agent), 'the network drives it');
    assert.equal(car.root.getComponents(E.ProceduralServiceCraftRenderer3D).length, 0);
    styles.add(car.spec.style);
    if (car.spec.roof) roofs.add(car.spec.roof);
  }
  assert.ok(styles.size >= 4, 'hatchbacks, saloons, vans and a pickup');
  // Light to draw: what never moves apart is one shape, and cars of a style share their shapes.
  const meshes = (e) => e.getComponents(E.MeshRenderer).length + e.children.reduce((n, child) => n + meshes(child), 0);
  for (const car of traffic.fleet) assert.ok(meshes(car.root) <= 28, `${car.id} is ${meshes(car.root)} things to draw`);
  const vans = traffic.fleet.filter((c) => c.spec.style === 'van');
  assert.equal(vans.length, 2);
  assert.equal(vans[0].parts.glass.geometry, vans[1].parts.glass.geometry, 'one glasshouse shape for both vans');
  assert.equal(vans[0].parts.doorL.geometry, vans[1].parts.doorL.geometry);
  assert.equal(vans[0].glassFragments, vans[1].glassFragments, 'cut into shards once');
  assert.notEqual(vans[0].paint, vans[1].paint, 'each its own paint');
  assert.ok(roofs.size >= 4, 'a patrol car, a taxi, a delivery car, an ambulance, a broadcast van');
  // Nothing in the traffic is one of the engine's one-piece vehicles any more.
  const kits = [];
  const visit = (e) => {
    kits.push(...e.getComponents(E.ProceduralServiceCraftRenderer3D));
    for (const child of e.children) visit(child);
  };
  for (const e of scene.rootEntities) visit(e);
  assert.equal(kits.length, 0);
});

test('on the network: every car keeps to its lane, its wheels roll as far as it goes and steer into the bends', () => {
  const log = traffic.fleet.map((car) => ({ car, gone: 0, spin0: car.state.wheelSpinRad, steer: 0, x: car.state.x, z: car.state.z, yaw: car.state.yawRad, stopped: 0, top: 0 }));
  for (let i = 0; i < 60 * 45; i++) {
    frame(null);
    for (const l of log) {
      const s = l.car.state;
      assert.equal(l.car.ai.driver.mode, 'lane');
      const step = Math.hypot(s.x - l.x, s.z - l.z);
      assert.ok(step < TRAFFIC.cruise * DT * 1.3, `${l.car.id} jumped ${step} m`);
      assert.ok(Math.abs(wrap(s.yawRad - l.yaw)) < 0.035, `${l.car.id} swung ${wrap(s.yawRad - l.yaw)} rad in a frame`);
      l.gone += step;
      l.x = s.x;
      l.z = s.z;
      l.yaw = s.yawRad;
      l.steer = Math.max(l.steer, Math.abs(s.steerAngleRad));
      l.top = Math.max(l.top, s.forwardSpeed);
      if (s.forwardSpeed < 0.05) l.stopped++;
      assert.ok(offLane(l.car) < 0.6, `${l.car.id} is ${offLane(l.car)} m off its lane`);
      // (In a tight bend the rear axle cuts inside the front one and goes a little slower.)
      assert.ok(s.forwardSpeed < l.car.ai.agent.speed + 0.4 && s.forwardSpeed > l.car.ai.agent.speed * 0.72 - 0.4, `at the network's speed: ${s.forwardSpeed} of ${l.car.ai.agent.speed}`);
      const t = l.car.root.transform.position;
      assert.ok(Math.abs(t[0] - s.x) < 1e-6 && Math.abs(t[2] - s.z) < 1e-6, 'drawn where it is');
    }
  }
  let waited = 0;
  for (const l of log) {
    const rolled = (l.car.state.wheelSpinRad - l.spin0) * CAR_FIT.wheelRadius;
    assert.ok(l.gone > 120, `${l.car.id} went ${l.gone} m`);
    assert.ok(Math.abs(rolled - l.gone) < l.gone * 0.03, `${l.car.id}: wheels rolled ${rolled} m of ${l.gone}`);
    assert.ok(l.steer > 0.25, `${l.car.id} steered ${l.steer} rad at most`);
    assert.ok(l.top <= (l.car.spec.cruise || TRAFFIC.cruise) + 0.3 && l.top > 5);
    if (l.stopped > 30) waited++;
    // The wheels are drawn turned and rolled.
    assert.ok(l.car.wheels[2].spin.transform.rotationQuaternion.some((n, k) => k < 3 && Math.abs(n) > 1e-6) || rolled % (2 * Math.PI * CAR_FIT.wheelRadius) < 0.01);
  }
  assert.ok(waited >= 2, `${waited} cars waited at the lights`);
  for (const a of traffic.fleet) for (const b of traffic.fleet) if (a !== b) assert.ok(clearance(a, b) > 0.3, 'nobody runs into the car in front');
});

test('a car parked in the lane is driven around, not through; with no room, the traffic waits behind it', () => {
  // On the long straight of the east-west street, well before anyone gets there.
  const lane = route.byId.get('east-loop');
  const at = lanePose(lane, 30);
  put(mine, at.x, at.z, at.yaw, 0);
  let passed = 0;
  let least = Infinity;
  let widest = 0;
  const before = [mine.state.x, mine.state.z];
  for (let i = 0; i < 60 * 60 && passed < 3; i++) {
    frame(null);
    for (const car of traffic.fleet) {
      if (Math.hypot(car.state.x - at.x, car.state.z - at.z) > 12) continue;
      least = Math.min(least, clearance(car, mine));
      widest = Math.max(widest, Math.abs(car.ai.off));
      if (car.ai.agent.laneId === 'east-loop' && !car.passedIt && car.ai.agent.distanceOnLane > 30 + 8) {
        car.passedIt = true;
        passed++;
      }
    }
  }
  assert.equal(passed, 3, 'three cars got by');
  assert.ok(least > 0.2, `the closest came within ${least} m`);
  assert.ok(widest >= 2.3, `pulled out ${widest} m`);
  assert.deepEqual([mine.state.x, mine.state.z], before, 'and it was not touched');
  assert.equal(mine.damage.damage, 0);
  for (let i = 0; i < 60 * 4; i++) frame(null);
  for (const car of traffic.fleet) if (Math.hypot(car.state.x - at.x, car.state.z - at.z) > 25) assert.ok(Math.abs(car.ai.off) < 0.01, 'back on the lane afterwards');
  assert.deepEqual(traffic.counts(), { driven: 6, lane: 6, left: 0, garage: 0 });
  put(mine, 70, 70, 0, 0);
});

test('the player on foot in the road: the traffic stops for them or goes around, and never runs them over', () => {
  const lane = route.byId.get('west-loop');
  const at = lanePose(lane, 20);
  player.x = at.x;
  player.z = at.z;
  let least = Infinity;
  let near = 0;
  for (let i = 0; i < 60 * 40; i++) {
    frame(null);
    for (const car of traffic.fleet) {
      for (const c of carBlockers(car)) least = Math.min(least, Math.hypot(c.x - player.x, c.z - player.z) - c.r);
      if (Math.hypot(car.state.x - player.x, car.state.z - player.z) < 8) near++;
    }
  }
  assert.ok(near > 60, 'cars did come by');
  assert.ok(least > 0.35, `the nearest body came within ${least} m of them`);
  player.x = 70;
  player.z = 66;
});

test('driving into a traffic car: it is shoved off its lane and dented like any car; its driver waits, then drives it back', () => {
  // Whoever comes along the east-west street next, at speed.
  const onStreet = (c) => c.lane && c.ai.agent.laneId === 'east-loop' && c.ai.agent.distanceOnLane > 15 && c.ai.agent.distanceOnLane < 40 && c.state.forwardSpeed > 5;
  for (let k = 0; k < 60 * 90 && !traffic.fleet.some(onStreet); k++) frame(null);
  const car = traffic.fleet.find(onStreet);
  assert.ok(car, 'someone is on the street');
  const s = car.state;
  // Into its flank, from its right, aimed where it will be.
  const lead = 0.75;
  const ax = s.x + s.vx * lead;
  const az = s.z + s.vz * lead;
  const rightX = -Math.cos(s.yawRad);
  const rightZ = Math.sin(s.yawRad);
  put(mine, ax + rightX * 9, az + rightZ * 9, Math.atan2(-rightX, -rightZ), 12);
  const modes = [];
  const hazards = new Set();
  let far = 0;
  let turned = 0;
  let struckAt = null;
  const yaw0 = s.yawRad;
  let i = 0;
  for (; i < 60 * 40; i++) {
    const hit = modes.length > 0;
    frame(mine, { x: 0, y: hit ? -1 : 0.4 });
    if (hit && Math.abs(mine.state.forwardSpeed) < 0.3) put(mine, mine.state.x, mine.state.z, mine.state.yawRad, 0);
    const mode = car.ai.driver.mode;
    if (mode !== 'lane' && modes.at(-1) !== mode) modes.push(mode);
    if (mode === 'lane' && modes.length) break;
    if (mode !== 'lane') {
      if (!struckAt) struckAt = { speed: Math.hypot(s.vx, s.vz), spin: s.yawRateRadPerSec };
      hazards.add(`${mode}:${car.hazard}`);
      far = Math.max(far, offLane(car));
      turned = Math.max(turned, Math.abs(wrap(s.yawRad - yaw0)));
      assert.equal(car.lane, false);
      assert.equal(car.ai.agent.enabled, false, 'the network has let go of it');
      assert.ok(!collision.blocked(s.x, s.z, 0.6), 'not shoved into a building');
      // Once the player has backed off, nothing is inside anything.
    }
  }
  assert.deepEqual(modes, ['knocked', 'waiting', 'recovering'], 'slid, sat there, drove back');
  assert.ok(struckAt && struckAt.speed > 2, `it was moved: off at ${struckAt && struckAt.speed} m/s`);
  assert.ok(far > 0.8, `shoved ${far} m off its lane`);
  assert.ok(turned > 0.1, `and turned ${turned} rad`);
  assert.ok(car.damage.damage > 0.03 && mine.damage.damage > 0.03, `both damaged: ${car.damage.damage}, ${mine.damage.damage}`);
  assert.ok(car.damage.stage >= STAGE.light, 'enough to show');
  const lost = PARTS.filter((name) => !car.parts[name].entity.isActive);
  assert.ok(lost.length >= 1, 'it shed a part');
  // Dented: the body's own vertices have moved.
  let moved = 0;
  for (let k = 0; k < car.lower.vertices.length; k++) if (Math.abs(car.lower.vertices[k] - car.lowerRest[k]) > 1e-4) moved++;
  assert.ok(moved > 20, `${moved} numbers of its body changed`);
  assert.deepEqual([...hazards].sort(), ['knocked:true', 'recovering:false', 'waiting:true'], 'hazard lights while it stands');
  // Back in the traffic, as it is: the dents stay.
  assert.equal(car.lane, true);
  assert.equal(car.ai.agent.enabled, true);
  assert.ok(offLane(car) < TRAFFIC.rejoinLateral + 0.8);
  put(mine, 70, 70, 0, 0);
  player.x = 70;
  player.z = 66;
  const from = [s.x, s.z];
  let gone = 0;
  for (let k = 0; k < 60 * 25; k++) {
    frame(null);
    gone = Math.max(gone, Math.hypot(s.x - from[0], s.z - from[1]));
  }
  assert.ok(gone > 20, `driving on: ${gone} m further`);
  assert.equal(car.lane, true);
  assert.ok(Math.abs(car.ai.off) < 0.05 && offLane(car) < 0.6, 'on the lane again');
  assert.ok(car.damage.damage > 0.03, 'still dented');
  assert.deepEqual(traffic.counts(), { driven: 6, lane: 6, left: 0, garage: 0 });
});

test('a traffic car that slides into a parked car shoves and dents it in turn', () => {
  const car = traffic.fleet.find((c) => c.lane && c.state.forwardSpeed > 6 && offLane(c) < 0.3 && c.damage.damage === 0) || traffic.fleet.find((c) => c.lane && c.state.forwardSpeed > 6);
  const s = car.state;
  // A car appears across its path, too close to stop for.
  put(mine, s.x + Math.sin(s.yawRad) * 4.6, s.z + Math.cos(s.yawRad) * 4.6, s.yawRad + Math.PI / 2, 0);
  const home = [mine.state.x, mine.state.z];
  const before = mine.damage.damage;
  let shoved = false;
  let crashed = false;
  for (let i = 0; i < 60 * 3; i++) {
    frame(null);
    shoved = shoved || mine.shoved;
    crashed = crashed || car.ai.driver.mode === 'knocked';
  }
  assert.ok(crashed, 'it has had a crash');
  assert.ok(shoved, 'the parked car was shoved');
  assert.ok(Math.hypot(mine.state.x - home[0], mine.state.z - home[1]) > 0.5, 'and moved');
  assert.ok(mine.damage.damage > before && car.damage.damage > 0, 'both damaged');
  put(mine, 70, 70, 0, 0);
  for (let i = 0; i < 60 * 25 && car.ai.driver.mode !== 'lane' && car.ai.driver.mode !== 'stalled'; i++) frame(null);
});

test('the player takes a traffic car: it is theirs to drive, it stays where they leave it, and another joins the traffic unseen', () => {
  const car = traffic.fleet.find((c) => c.lane && c.state.forwardSpeed > 4);
  const fleet = traffic.fleet.length;
  const s = car.state;
  let added = null;
  /** The camera trails the player by a few metres; the replacement has to turn up where it does not look. */
  const watch = (driving) => {
    eye = [player.x + 2, 3.5, player.z + 7];
    frame(driving ? car : null, driving || undefined);
    if (added || traffic.fleet.length === fleet) return;
    added = traffic.fleet.at(-1);
    // (It has rolled a frame since it appeared.)
    const to = [added.state.x - eye[0], added.state.z - eye[2]];
    const look = [player.x - eye[0], player.z - eye[2]];
    const angle = Math.acos((to[0] * look[0] + to[1] * look[1]) / (Math.hypot(...to) * Math.hypot(...look)));
    assert.ok(angle > TRAFFIC.halfView - 0.03 || Math.hypot(...to) > TRAFFIC.far - 1, `it appeared where the camera does not look: ${angle} rad off the view`);
    assert.ok(Math.hypot(added.state.x - player.x, added.state.z - player.z) >= TRAFFIC.near - 1, 'and not close by');
    assert.ok(added.lane && offLane(added) < 0.3, 'on a lane');
    for (const other of cars) if (other !== added) assert.ok(Math.hypot(other.state.x - added.state.x, other.state.z - added.state.z) >= TRAFFIC.spawnGap - 0.5, `clear of ${other.id}`);
  };
  // Beside it, pressing the key (src/logic/mount.js decides that; here the outcome: the player is in it).
  const speed = s.forwardSpeed;
  const dist = car.ai.agent.distanceOnLane;
  watch({ x: 0, y: 1 });
  assert.equal(car.ai.driver.mode, 'free');
  assert.equal(car.lane, false);
  assert.equal(car.ai.agent.enabled, false, 'no longer a network agent');
  assert.ok(Math.abs(s.forwardSpeed - speed) < 1, `it carries on from the speed it had: ${s.forwardSpeed} of ${speed}`);
  assert.equal(traffic.counts().driven, 5);
  // Driven off the road by the player, where no lane goes.
  let top = 0;
  const from = [s.x, s.z];
  for (let i = 0; i < 60 * 2; i++) {
    watch({ x: 0.25, y: 1 });
    top = Math.max(top, s.forwardSpeed);
  }
  assert.ok(top > speed + 3, `under the player's foot: up to ${top} m/s`);
  assert.ok(Math.hypot(s.x - from[0], s.z - from[1]) > 12 && nearestLane(route, s.x, s.z).gap > 1, 'driven away, off the lane');
  assert.ok(Math.abs(car.ai.agent.distanceOnLane - dist) < 1, 'the network is not moving anything for it');
  for (let i = 0; i < 60 * 4; i++) watch({ x: 0, y: Math.abs(s.forwardSpeed) > 0.3 ? -1 : 0 });
  parkCar(s);
  // The player steps out and stands next to it.
  const left = [s.x, s.z, s.yawRad];
  player.x = s.x + 2;
  player.z = s.z;
  for (let i = 0; i < 60 * 30; i++) watch(null);
  assert.ok(added, 'a replacement came');
  assert.ok(cars.includes(added) && added.damage && added.pushers && added.glassFragments, 'a whole car, like the others');
  assert.deepEqual(traffic.counts(), { driven: 6, lane: 6, left: 1, garage: 0 });
  assert.deepEqual([s.x, s.z, s.yawRad], left, 'the one that was taken stands where it was left');
  assert.equal(car.ai.driver.mode, 'free');
  assert.ok(cars.includes(car) && car.root.isActive, 'a parked car like the others');
});

test('a wrecked traffic car burns where it stopped, is cleared away, and the traffic is made up again', () => {
  const car = traffic.fleet.find((c) => c.lane && c.state.forwardSpeed > 3 && Math.hypot(c.state.x - player.x, c.state.z - player.z) < TRAFFIC.far) || traffic.fleet.find((c) => c.lane);
  const s = car.state;
  const fleet = traffic.fleet.length;
  player.x = s.x + 6;
  player.z = s.z + 6;
  eye = null;
  // Struck again and again (the blows themselves, as src/knocks.js hands them out).
  for (let n = 0; n < 12 && !car.wrecked; n++) {
    car.shoved = true;
    car.onKnock(car);
    wrecks.hitCar(car, 26, Math.sin(s.yawRad), Math.cos(s.yawRad));
    for (let i = 0; i < 30; i++) frame(null);
  }
  assert.ok(car.wrecked, 'it is a wreck');
  for (let i = 0; i < 90; i++) frame(null);
  assert.equal(car.ai.driver.mode, 'wreck');
  assert.equal(car.lane, false);
  assert.equal(car.ai.agent.enabled, false);
  const at = [s.x, s.z];
  // It burns there for all to see; meanwhile another car joins the traffic somewhere out of sight.
  for (let i = 0; i < 60 * 5; i++) frame(null);
  assert.deepEqual([s.x, s.z], at, 'the wreck stays where it stopped');
  assert.ok(cars.includes(car) && car.root.isActive);
  assert.equal(traffic.counts().driven, 6, 'the traffic is made up');
  assert.equal(traffic.fleet.length, fleet + 1);
  const fresh = traffic.fleet.at(-1);
  assert.ok(fresh.lane && Math.hypot(fresh.state.x - player.x, fresh.state.z - player.z) >= TRAFFIC.far - 8, 'far from the player');
  // The player walks away: the wreck is cleared.
  player.x = s.x > 0 ? s.x - 75 : s.x + 75;
  player.z = s.z > 0 ? s.z - 75 : s.z + 75;
  for (let i = 0; i < 60 * (DAMAGE.farRespawnSec + 3); i++) frame(null);
  assert.equal(traffic.fleet.filter((c) => c.wrecked).length, 0, 'no wreck left in town');
  assert.ok(!cars.includes(car) && !traffic.fleet.includes(car) && traffic.garage.includes(car), 'put away');
  assert.equal(car.root.isActive, false, 'and not drawn');
  assert.equal(traffic.counts().driven, 6);
  // The next car the town needs is that one, made new.
  const taken = traffic.fleet.find((c) => c.lane && Math.hypot(c.state.x - player.x, c.state.z - player.z) > 40);
  ambient.update(0, { player: { x: taken.state.x, y: 0, z: taken.state.z }, mode: 'car', mountId: taken.id, eye });
  parkCar(taken.state);
  for (let i = 0; i < 60 * 4; i++) frame(null);
  assert.ok(cars.includes(car) && car.root.isActive && car.lane, 'back in the traffic');
  assert.equal(traffic.garage.length, 0);
  assert.equal(car.damage.damage, 0);
  assert.equal(car.wrecked, false);
  assert.ok(PARTS.every((name) => car.parts[name].entity.isActive) && car.wheels.every((w) => w.steer.isActive), 'every part back');
  assert.deepEqual([...car.lower.vertices.slice(0, 60)], [...car.lowerRest.slice(0, 60)], 'dents out');
  assert.ok(Math.hypot(s.x - at[0], s.z - at[1]) > 10, 'not where the wreck was');
  assert.equal(traffic.counts().driven, 6);
});

test('cars the player keeps taking do not pile up: beyond a few, the one left longest is cleared when nobody sees it', () => {
  eye = null;
  for (let n = 0; n < TRAFFIC.maxLeft + 3; n++) {
    const car = traffic.fleet.find((c) => c.lane);
    // In, and straight out again: it stands where it was, in the road.
    player.x = car.state.x;
    player.z = car.state.z;
    mount.id = car.id;
    ambient.update(0, { player, mode: 'car', mountId: car.id, eye });
    assert.equal(car.ai.driver.mode, 'free');
    parkCar(car.state);
    // Then the player is somewhere far from everything for a while.
    player.x = n % 2 ? 88 : -88;
    player.z = n % 2 ? -88 : 88;
    for (let i = 0; i < 60 * 8; i++) frame(null);
    const c = traffic.counts();
    assert.ok(c.driven + c.left === traffic.fleet.length);
    assert.ok(traffic.fleet.length <= L.TRAFFIC_CARS.length + TRAFFIC.maxLeft, `${traffic.fleet.length} traffic cars in town after ${n + 1} were taken`);
    assert.ok(c.driven >= L.TRAFFIC_CARS.length - 1, `${c.driven} still driving`);
  }
  assert.equal(traffic.counts().left, TRAFFIC.maxLeft);
  assert.equal(cars.length, 1 + traffic.fleet.length, 'the town\'s list holds exactly the cars that stand in it');
  for (const car of traffic.garage) assert.equal(car.root.isActive, false);
});
