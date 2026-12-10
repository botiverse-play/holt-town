// Drives a car through the logic layer with the engine's real single-track drift model.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/engine.mjs';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { CAR_CIRCLES, CAR_FIT, carCircles, carControls, parkCar, resolveCar, stepCar } from '../src/logic/drive.js';
import * as L from '../src/logic/layout.js';
import { createMountState, exitSpot, pressMount, tickMount } from '../src/logic/mount.js';
import { slopeAttitude, yawPitchRollQuat, rotateByQuat } from '../src/logic/attitude.js';

const { createBicycleDriftState3D, evaluateBicycleDriftStep3D } = await import('@holtjs/stage/entity');

const DEG = Math.PI / 180;
const trees = L.scatterTrees(64).map((t) => ({ kind: 'circle', x: t.x, z: t.z, r: 0.45, top: t.height }));
const colliders = [...pieceColliders, ...trees];
const collision = createCollisionWorld(colliders);
const env = (blockers = []) => ({
  collision,
  blockers,
  groundAt: L.standHeight,
  surfaceAt: L.surfaceAt,
  constrain: L.constrainToDrivable,
});
const DT = 1 / 60;

function drive(state, seconds, stick, e = env()) {
  let hits = 0;
  for (let t = 0; t < seconds; t += DT) hits += stepCar(state, DT, stick, e, evaluateBicycleDriftStep3D);
  return hits;
}
const carAt = (x, z, yawDeg) => createBicycleDriftState3D({ x, z, yawRad: yawDeg * DEG });

test('at least three parked cars, in different districts, clear of everything and off the traffic loop', () => {
  assert.ok(L.CARS.length >= 3);
  const nearest = (c) =>
    L.DISTRICTS.map((d) => [Math.hypot(d.x - c.x, d.z - c.z), d.id]).sort((a, b) => a[0] - b[0])[0][1];
  assert.ok(new Set(L.CARS.map(nearest)).size >= 3, 'spread over districts');
  assert.equal(new Set(L.CARS.map((c) => c.id)).size, L.CARS.length);
  for (const c of L.CARS) {
    for (const circle of carCircles(c.x, c.z, c.yaw * DEG)) {
      assert.ok(!collision.blocked(circle.x, circle.z, circle.r + 0.3), `${c.id} is parked inside something`);
      assert.notEqual(L.surfaceAt(circle.x, circle.z), L.SURFACE.grass, `${c.id} is parked on the grass`);
      for (const lane of L.TRAFFIC_LANES) {
        assert.ok(L.distToPolyline(circle.x, circle.z, lane.points) > circle.r + 2.2, `${c.id} is on traffic lane ${lane.id}`);
      }
    }
    assert.ok(Math.hypot(c.x - L.WORLD.spawn.x, c.z - L.WORLD.spawn.z) > 10, 'not on top of the player spawn');
  }
});

test('the circles cover the body', () => {
  const reach = Math.max(...CAR_CIRCLES.map(([o, r]) => Math.abs(o) + r));
  assert.ok(reach >= CAR_FIT.length / 2 && reach < CAR_FIT.length / 2 + 0.2);
  assert.ok(CAR_CIRCLES.every(([, r]) => r >= CAR_FIT.width / 2));
});

test('accelerate along the avenue, then brake to a stop', () => {
  const car = carAt(0, 40, 180); // facing north on the avenue
  drive(car, 3, { x: 0, y: 1 });
  assert.ok(car.forwardSpeed > 14 && car.forwardSpeed < 21, `speed after 3 s: ${car.forwardSpeed}`);
  assert.ok(car.z < 40 - 25, `covered ${40 - car.z} m`);
  assert.ok(Math.abs(car.x) < 0.01, 'straight');
  // S brakes first...
  const before = car.z;
  drive(car, 1.3, { x: 0, y: -1 });
  assert.ok(car.forwardSpeed < 2, `speed after braking: ${car.forwardSpeed}`);
  assert.ok(before - car.z < 16, `stopping distance ${before - car.z}`);
  // ...and then reverses.
  drive(car, 2, { x: 0, y: -1 });
  assert.ok(car.forwardSpeed < -2 && car.forwardSpeed >= -6.01, `reverse speed: ${car.forwardSpeed}`);
});

test('lifting off rolls to a stop and holds, so the driver can get out', () => {
  const car = carAt(0, 40, 180);
  drive(car, 2, { x: 0, y: 1 });
  drive(car, 1, { x: 0, y: 0 });
  assert.ok(car.forwardSpeed > 5, `coasting, not braking: ${car.forwardSpeed}`);
  drive(car, 9, { x: 0, y: 0 });
  assert.ok(Math.abs(car.forwardSpeed) < 0.05, `still rolling at ${car.forwardSpeed}`);
});

test('steering turns the way the stick points, with a believable turning circle', () => {
  const right = carAt(0, 30, 180);
  drive(right, 1.2, { x: 0, y: 1 });
  drive(right, 1, { x: 1, y: 0.4 });
  // Facing north (-Z), the driver's right is east (+X).
  assert.ok(right.x > 0.5, `turned to x=${right.x}`);
  assert.ok(right.steerAngleRad < -0.2, 'front wheels steer right');
  // Slow full-lock circle: radius = wheelbase / tan(max steer), a few metres.
  const circle = carAt(-26, -26 + 14, 90);
  let minX = Infinity;
  let maxX = -Infinity;
  for (let t = 0; t < 14; t += DT) {
    stepCar(circle, DT, { x: -1, y: circle.forwardSpeed < 3 ? 0.5 : 0 }, { ...env(), collision: createCollisionWorld([]) }, evaluateBicycleDriftStep3D);
    if (t > 3) {
      minX = Math.min(minX, circle.x);
      maxX = Math.max(maxX, circle.x);
    }
  }
  const radius = (maxX - minX) / 2;
  assert.ok(radius > 3.5 && radius < 7, `turning radius ${radius}`);
});

test('grass is slower than tarmac', () => {
  const road = carAt(0, 45, 180);
  assert.equal(drive(road, 4, { x: 0, y: 1 }), 0, 'a clear run up the avenue');
  const grass = carAt(-80, 12, 180);
  const open = { ...env(), collision: createCollisionWorld([]) };
  for (let t = 0; t < 4; t += DT) stepCar(grass, DT, { x: 0, y: 1 }, open, evaluateBicycleDriftStep3D);
  assert.equal(L.surfaceAt(-80, 12), L.SURFACE.grass);
  assert.ok(road.forwardSpeed > 18, `road top speed ${road.forwardSpeed}`);
  assert.ok(grass.forwardSpeed < road.forwardSpeed * 0.65, `grass speed ${grass.forwardSpeed}`);
});

test('a car does not pass through a building, head-on or scraping', () => {
  // The pagoda is the biggest box in the west of town; drive at it from the ring road.
  const pagoda = colliders.find((c) => c.piece && c.piece.startsWith('pagoda:0'));
  for (const offset of [0, 2.5]) {
    const car = carAt(pagoda.x - 16, pagoda.z + offset, 90);
    const hits = drive(car, 6, { x: 0, y: 1 });
    assert.ok(hits > 0, 'reached the wall');
    for (const c of carCircles(car.x, car.z, car.yawRad)) {
      assert.ok(!collision.blocked(c.x, c.z, c.r - 0.05), `a circle ended inside a collider (offset ${offset})`);
    }
    assert.ok(car.x < pagoda.x, 'still on the near side');
    assert.ok(Math.abs(car.forwardSpeed) < 3, `pinned against the wall at ${car.forwardSpeed} m/s`);
  }
});

test('a car cannot drive into the sea or off the map', () => {
  const south = carAt(-30, 56, 0); // on the quay, facing the water
  drive(south, 4, { x: 0, y: 1 });
  for (const c of carCircles(south.x, south.z, south.yawRad)) assert.ok(c.z + c.r <= L.WORLD.quayZ + 1e-6, `wheel over the quay edge: ${c.z}`);
  assert.ok(L.standHeight(south.x, south.z) >= 0);
  const west = carAt(-80, 0, -90);
  for (let t = 0; t < 8; t += DT) stepCar(west, DT, { x: 0, y: 1 }, { ...env(), collision: createCollisionWorld([]) }, evaluateBicycleDriftStep3D);
  assert.ok(west.x >= -L.WORLD.half - 1e-6);
});

test('traffic and other parked vehicles are solid', () => {
  const blocker = { x: 0, z: 20, r: 1.6 };
  const car = carAt(0, 40, 180);
  drive(car, 5, { x: 0, y: 1 }, env([blocker]));
  for (const c of carCircles(car.x, car.z, car.yawRad)) {
    assert.ok(Math.hypot(c.x - blocker.x, c.z - blocker.z) >= c.r + blocker.r - 1e-6);
  }
  assert.ok(car.z > 20, 'did not get past it');
  // A blocker that drives into a parked car shoves it along.
  const parked = carAt(10, 10, 0);
  resolveCar(parked, env([{ x: 10, z: 10.5, r: 1.2 }]));
  assert.ok(Math.hypot(parked.x - 10, parked.z - 10) > 0.3);
});

test('enter a parked car, drive it away, stop, step out beside it', () => {
  const spec = L.CARS[0];
  const car = carAt(spec.x, spec.z, spec.yaw);
  assert.equal(drive(carAt(spec.x, spec.z, spec.yaw), 1.5, { x: 0, y: 1 }), 0, 'room to pull away');
  const thing = () => ({ id: spec.id, kind: 'car', x: car.x, z: car.z, yaw: car.yawRad, speed: car.forwardSpeed });
  const mount = createMountState();
  const player = { x: spec.x + 2, z: spec.z };
  assert.equal(pressMount(mount, player, [thing()]), 'mount');
  assert.equal(mount.mode, 'car');
  drive(car, 3, { x: 0, y: 1 });
  tickMount(mount, 3);
  assert.equal(pressMount(mount, player, [thing()]), null, 'too fast to get out');
  drive(car, 1.5, { x: 0, y: -1 });
  drive(car, 1, { x: 0, y: 0 });
  assert.ok(Math.hypot(car.x - spec.x, car.z - spec.z) > 15, 'drove away');
  assert.equal(pressMount(mount, player, [thing()]), 'dismount');
  parkCar(car);
  const circles = carCircles(car.x, car.z, car.yawRad);
  const spot = exitSpot(thing(), (x, z) => !collision.blocked(x, z, 0.4) && circles.every((c) => Math.hypot(x - c.x, z - c.z) > c.r + 0.36), [1.7, 2.4]);
  assert.ok(spot, 'somewhere to stand');
  assert.ok(Math.hypot(spot.x - car.x, spot.z - car.z) < 3.5);
});

test('controls: reverse steering keeps the wheel direction, idle brakes', () => {
  assert.deepEqual(carControls({ x: 1, y: 1 }, 5), { throttle: 1, steer: -1, brake: 0, handbrake01: 0 });
  assert.equal(carControls({ x: 0, y: 1 }, 5, 1).handbrake01, 1);
  assert.ok(carControls({ x: 0, y: 0 }, 5).brake > 0);
  assert.ok(carControls({ x: 0, y: 0 }, 0.1).brake > carControls({ x: 0, y: 0 }, 5).brake);
});

test('attitude: quaternion matches yaw, nose-down pitch and right roll; slopes tilt the body', () => {
  const near = (a, b) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-9), `${a} != ${b}`);
  near(rotateByQuat(yawPitchRollQuat(Math.PI / 2), [0, 0, 1]), [1, 0, 0]); // +yaw turns +Z toward +X
  assert.ok(rotateByQuat(yawPitchRollQuat(0, 0.3), [0, 0, 1])[1] < 0, 'positive pitch is nose down');
  assert.ok(rotateByQuat(yawPitchRollQuat(0, 0, 0.3), [-1, 0, 0])[1] < 0, 'positive roll drops the right side (-X)');
  const uphillNorth = (x, z) => -z * 0.1;
  const a = slopeAttitude(uphillNorth, 0, 0, Math.PI, 2.6, 1.5); // facing north, uphill
  assert.ok(a.pitch < 0, 'nose up');
  assert.ok(Math.abs(a.roll) < 1e-9);
  const tilted = slopeAttitude((x) => x * 0.1, 0, 0, 0, 2.6, 1.5); // +X (left) is higher
  assert.ok(tilted.roll > 0, 'leans right');
});
