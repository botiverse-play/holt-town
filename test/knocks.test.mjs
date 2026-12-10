// Collisions end to end in a real engine scene on the software backend: loose bodies behind the
// seam (src/bodies.js), then cars, traffic, pedestrians and props meeting each other (src/knocks.js),
// with the engine's real traffic and crowd simulations running.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestScene } from './helpers/engine.mjs';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { KNOCK, MASS, TIDY } from '../src/logic/impact.js';
import { boxHalfHeight } from '../src/logic/tumble.js';
import * as L from '../src/logic/layout.js';

const E = await import('@holtjs/stage/entity');
const { createCar, driveCar, carBlockers } = await import('../src/car.js');
const { createAmbient } = await import('../src/ambient.js');
const { createBodies } = await import('../src/bodies.js');
const { createKnocks } = await import('../src/knocks.js');
const { createWrecks } = await import('../src/wrecks.js');

const DT = 1 / 60;
const collision = createCollisionWorld(pieceColliders);
const flat = () => 0;

// --- the seam -----------------------------------------------------------------------------------

function yard() {
  // One wall to the east, nothing else.
  const town = createCollisionWorld([{ kind: 'box', x: 12, z: 0, hx: 0.5, hz: 10, yaw: 0, top: 6 }]);
  const bodies = createBodies({ groundAt: flat, collision: town });
  const crate = (x, y, z) => bodies.addBox({ half: [0.3, 0.3, 0.3], mass: 6, x, y, z });
  return { bodies, crate };
}

/** How much a box's own up axis points up: 1 standing, 0 on a side, -1 on its head. */
const upOf = (b) => 1 - 2 * (b.rotation[0] ** 2 + b.rotation[2] ** 2);
/** Resting on one of its faces on flat ground at height 0. */
const onAFace = (b) => Math.abs(b.position[1] - boxHalfHeight(b.rotation, b.half)) < 0.01 && [1, 0, -1].some((u) => Math.abs(upOf(b) - u) < 0.02);

test('boxes start asleep; a stack that is woken stays a stack and goes back to sleep by itself', () => {
  const { bodies, crate } = yard();
  const stack = [crate(0, 0.3, 0), crate(0.02, 0.9, 0.01), crate(0, 1.5, 0)];
  bodies.step(DT);
  assert.deepEqual({ ...bodies.counts() }, { boxes: 3, awake: 0, figures: 0, pushers: 0, walls: 1 });
  for (const b of stack) bodies.wake(b);
  assert.equal(bodies.counts().awake, 3);
  let t = 0;
  for (; t < 5 && bodies.counts().awake > 0; t += DT) bodies.step(DT);
  assert.ok(t < 1.5, `asleep again after ${t} s`);
  stack.forEach((b, i) => {
    assert.ok(b.body.isSleeping, 'asleep in the solver, not only by this module\'s count');
    assert.ok(Math.abs(b.position[1] - (0.3 + 0.6 * i)) < 0.01, `box ${i} at height ${b.position[1]}`);
    assert.ok(Math.hypot(b.position[0], b.position[2]) < 0.03, `box ${i} slid off`);
    assert.ok(upOf(b) > 0.9999, `box ${i} leans`);
    assert.deepEqual([...b.velocity], [0, 0, 0]);
    assert.deepEqual([...b.spin], [0, 0, 0]);
  });
  // Ten more seconds kept awake by hand: a pile does not creep.
  const before = stack.map((b) => [...b.position]);
  for (let i = 0; i < 600; i++) {
    if (i % 20 === 0) for (const b of stack) bodies.wake(b);
    bodies.step(DT);
  }
  stack.forEach((b, i) => assert.ok(Math.hypot(b.position[0] - before[i][0], b.position[1] - before[i][1], b.position[2] - before[i][2]) < 0.005, `box ${i} crept`));
});

test('a pusher knocks a stack away: the boxes tumble, nothing gains height or speed out of nowhere, a wall stops them, all rest on a face and sleep', () => {
  const { bodies, crate } = yard();
  const boxes = [crate(0, 0.3, 0), crate(0.02, 0.9, 0.01), crate(0, 1.5, 0), crate(0.7, 0.3, 0)];
  const car = bodies.addPusher(0.85);
  let top = 0;
  let fastest = 0;
  let spun = 0;
  let hits = 0;
  for (let i = 0; i < 60 * 10; i++) {
    const t = Math.min(i * DT, 1.2);
    bodies.movePusher(car, -8 + t * 10, 0.2, 0.1, i * DT < 1.2 ? 10 : 0, 0, 0);
    hits += bodies.step(DT);
    for (const b of boxes) {
      top = Math.max(top, b.position[1]);
      fastest = Math.max(fastest, Math.hypot(...b.velocity));
      spun = Math.max(spun, Math.hypot(b.spin[0], b.spin[2]));
      assert.ok(b.position[1] > 0.25, `through the floor: ${b.position[1]}`);
      assert.ok(b.position[0] < 12 - 0.5 - 0.25, `through the wall: ${b.position[0]}`);
    }
  }
  assert.ok(hits > 0, 'contacts were reported');
  const moved = boxes.filter((b) => Math.hypot(b.position[0], b.position[2]) > 1).length;
  assert.ok(moved >= 3, `${moved} of 4 were knocked away (the top one may drop where it stood)`);
  // The top of the stack starts at 1.8 m; a 10 m/s blow from a wall of a car sends nothing faster than itself and a bounce.
  assert.ok(top < 2.5, `highest point ${top} m`);
  assert.ok(fastest < 15, `fastest ${fastest} m/s for a 10 m/s blow`);
  assert.ok(spun > 1, `they turned over as they went (${spun} rad/s about a level axis)`);
  assert.equal(bodies.counts().awake, 0, 'everything came to rest');
  for (const b of boxes) {
    assert.ok(b.body.isSleeping);
    assert.ok(onAFace(b) || b.position[1] > 0.5, `at rest on an edge or a corner: y ${b.position[1]}, up ${upOf(b)}`);
    assert.ok(b.position[1] < 0.95, 'nothing left hanging in the air');
  }
});

test('thirty boxes sent off at once all come to rest and sleep; a box nobody touches is never woken', () => {
  const { bodies, crate } = yard();
  const near = [];
  for (let i = 0; i < 30; i++) near.push(crate(-10 + (i % 10) * 0.9, 0.3, -1 + Math.floor(i / 10) * 0.9));
  const far = crate(0, 0.3, 80);
  bodies.step(DT);
  assert.equal(bodies.counts().awake, 0);
  for (const b of near) bodies.kick(b, 3 + (b.position[2] + 1) * 2, 1.5, (b.position[0] % 2) - 0.5);
  assert.equal(bodies.counts().awake, 30, 'no budget: whatever is hit is simulated');
  let t = 0;
  let top = 0;
  for (; t < 10 && bodies.counts().awake > 0; t += DT) {
    bodies.step(DT);
    for (const b of near) top = Math.max(top, b.position[1]);
    assert.equal(far.awake, false);
  }
  assert.ok(t < 5, `all asleep after ${t} s`);
  assert.ok(top < 1.2, `highest ${top} m for a hop of 1.5 m/s`);
  for (const b of near) assert.ok(b.body.isSleeping && b.position[1] < 0.95 && b.position[0] > -10.5);
  assert.deepEqual([...far.position], [0, 0.3, 80]);
});

// --- the town -----------------------------------------------------------------------------------

const { engine, scene } = await createTestScene();
const SPECS = [
  { id: 'car-a', style: 'hatch', color: 0xc0392b, x: 70, z: 70, yaw: 0 },
  { id: 'car-b', style: 'sedan', color: 0x2e86de, x: 29, z: -21, yaw: -90 },
];
const cars = SPECS.map((spec) => createCar(scene, spec));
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
const ambient = createAmbient(scene, { colliders: pieceColliders, signalMaterials: { NS: [], EW: [] } });
const knocks = createKnocks(scene, { ambient, cars, collision, groundAt: L.standHeight, wrecks });
const player = { x: 70, y: 0, z: 60 };
const mount = { id: null, mode: 'foot' };
const [mine, other] = cars;

/** One frame in the order src/main.js runs it. `car`: the one being driven, or null for on foot. */
function frame(car, stick = { x: 0, y: 0 }) {
  if (car) {
    const parked = cars.filter((c) => c !== car).flatMap((c) => carBlockers(c));
    driveCar(car, DT, stick, collision, [...ambient.blockers, ...parked], 0);
    knocks.shunt(car);
    player.x = car.state.x;
    player.y = car.state.y;
    player.z = car.state.z;
  }
  mount.id = car ? car.id : null;
  wrecks.update(DT, player, mount);
  engine.update(DT);
  ambient.update(DT);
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

const where = (entity) => entity.transform.position;
for (let i = 0; i < 30; i++) frame(null);

test('a car that hits a pedestrian throws them; they land, lie a moment, get up and walk on', () => {
  const w = ambient.people.walkers.find((x) => x.agent.walkwayId === 'market');
  const start = [...where(w.chibi.root)];
  put(mine, start[0] - 12, start[2], Math.PI / 2, 12);
  const seen = [];
  let landed = null;
  let top = 0;
  let stoodAt = 0;
  for (let i = 0; i < 60 * 14; i++) {
    frame(mine, { x: 0, y: i < 40 ? 0.8 : -1 });
    const phase = w.knock.phase;
    if (seen.at(-1) !== phase) seen.push(phase);
    if (phase === 'flying') {
      const hips = w.figure.position;
      top = Math.max(top, hips[1]);
      assert.ok(hips[1] > -0.2, `under the ground: ${hips[1]}`);
      assert.equal(w.agent.enabled, false, 'the crowd simulation leaves them alone while they are down');
      assert.equal(w.blocker.x, 1e6, 'not an obstacle while down');
    }
    if (phase === 'lying' && !landed) landed = [...where(w.chibi.root)];
    if (phase === 'up' && seen.length > 1 && !stoodAt) stoodAt = i * DT;
    if (stoodAt && i * DT > stoodAt + 2) break;
  }
  assert.deepEqual(seen, ['up', 'flying', 'lying', 'rising', 'up']);
  assert.ok(top > 1 && top < 5, `thrown ${top} m high`);
  const thrown = Math.hypot(landed[0] - start[0], landed[2] - start[2]);
  assert.ok(thrown > 4 && thrown < 40, `thrown ${thrown} m`);
  assert.ok(landed[0] > start[0], 'the way the car was going');
  assert.ok(stoodAt < 12, `back up after ${stoodAt} s`);
  assert.equal(w.agent.enabled, true);
  assert.equal(w.down, false);
  const now = where(w.chibi.root);
  assert.ok(Math.hypot(now[0] - landed[0], now[2] - landed[2]) > 0.8, 'walking again, from where they got up');
  assert.ok(Math.abs(w.chibi.body.transform.position[1] - 0.66) < 0.08, 'upright');
  assert.equal(mine.damage.damage, 0, 'a pedestrian does not dent a car');
});

test('a car creeping up to a pedestrian does not throw them', () => {
  const w = ambient.people.walkers.find((x) => x.agent.walkwayId === 'quay' && x.knock.phase === 'up');
  const p = where(w.chibi.root);
  put(mine, p[0], p[2] - 4, 0, 1.2);
  for (let i = 0; i < 240; i++) {
    mine.state.vx *= 1;
    frame(mine, { x: 0, y: Math.abs(mine.state.forwardSpeed) < 1.2 ? 0.25 : 0 });
    assert.ok(Math.hypot(mine.state.vx, mine.state.vz) < KNOCK.minSpeed, 'kept below the speed that knocks people down');
  }
  assert.equal(w.knock.phase, 'up');
});

test('on foot the player only shoulders a pedestrian aside', () => {
  const w = ambient.people.walkers.find((x) => x.agent.walkwayId === 'garden' && x.knock.phase === 'up');
  put(mine, 70, 70, 0, 0);
  let pushed = 0;
  for (let i = 0; i < 400; i++) {
    // Stand right where they are about to walk.
    const p = where(w.chibi.root);
    if (i % 60 === 0) {
      player.x = p[0] + w.agent.vx * 0.5;
      player.z = p[2] + w.agent.vz * 0.5;
      player.y = p[1];
    }
    const before = [w.agent._worldX, w.agent._worldZ];
    frame(null);
    const d = Math.hypot(p[0] - player.x, p[2] - player.z);
    if (d < 0.75) pushed++;
    assert.ok(d > 0.3, `walked through the player: ${d}`);
    assert.ok(Math.hypot(w.agent._worldX - before[0], w.agent._worldZ - before[1]) < 0.2, 'nudged, not thrown');
  }
  assert.ok(pushed > 5, 'they did meet');
  assert.equal(w.knock.phase, 'up');
  assert.equal(knocks.counts().down, 0);
});

test('a car into a parked car: the blow is shared by mass, the struck one is shoved and spun and stops', () => {
  const t = other.state;
  const home = [t.x, t.z, t.yawRad];
  // T-bone, ahead of its middle.
  put(mine, 30.2, -33, 0, 11);
  let hit = null;
  let before = 0;
  for (let i = 0; i < 60 * 8; i++) {
    const v = Math.hypot(mine.state.vx, mine.state.vz);
    frame(mine);
    if (!hit && other.shoved) {
      hit = { own: Math.hypot(mine.state.vx, mine.state.vz), struck: Math.hypot(t.vx, t.vz), spin: t.yawRateRadPerSec, at: i * DT };
      before = v;
    }
    if (hit && !other.shoved && i * DT > hit.at + 0.5) break;
  }
  assert.ok(hit, 'they met');
  assert.ok(before > 8, `arrived at ${before} m/s`);
  assert.ok(hit.own < before * 0.6 && hit.own > 0.5, `the striker keeps some of its ${before} m/s: ${hit.own}`);
  assert.ok(hit.struck > 2, `the struck car moves off at ${hit.struck} m/s`);
  const lost = MASS.hatch * (before - hit.own);
  const gained = MASS.sedan * hit.struck;
  assert.ok(gained < lost * 1.25, `momentum given ${gained} of ${lost} lost`);
  assert.ok(Math.abs(hit.spin) > 0.3, `and turns at ${hit.spin} rad/s`);
  assert.equal(other.shoved, false, 'it has come to rest');
  assert.equal(Math.hypot(t.vx, t.vz), 0);
  assert.ok(Math.hypot(t.x - home[0], t.z - home[1]) > 1, 'somewhere else');
  assert.ok(Math.abs(t.yawRad - home[2]) > 0.15, 'facing another way');
  assert.ok(mine.damage.damage > 0.03 && other.damage.damage > 0.03, `both damaged: ${mine.damage.damage}, ${other.damage.damage}`);
  assert.ok(!collision.blocked(t.x, t.z, 0.5), 'not inside a building');
});

test('a car into a traffic vehicle knocks it off its line; it stands, steers back and drives on', () => {
  const v = ambient.traffic.cars.find((x) => x.spec.preset === 'patrol-cruiser' && Math.abs(where(x.entity)[0]) > 40 && Math.abs(where(x.entity)[2]) < 40) || ambient.traffic.cars[0];
  const p = where(v.entity);
  // Across its path, into its side.
  const ahead = [p[0] + v.vx * 0.9, p[2] + v.vz * 0.9];
  const side = [v.vz, -v.vx].map((c) => c / (Math.hypot(v.vx, v.vz) || 1));
  put(mine, ahead[0] + side[0] * 9, ahead[1] + side[1] * 9, Math.atan2(-side[0], -side[1]), 10);
  const phases = [];
  let far = 0;
  let turned = 0;
  const damage = mine.damage.damage;
  for (let i = 0; i < 60 * 12; i++) {
    frame(mine, { x: 0, y: phases.length ? -1 : 0.3 });
    if (phases.length && Math.abs(mine.state.forwardSpeed) < 0.3) put(mine, mine.state.x, mine.state.z, mine.state.yawRad, 0);
    const s = v.shove;
    if (s.phase !== 'idle' && phases.at(-1) !== s.phase) phases.push(s.phase);
    far = Math.max(far, Math.hypot(s.x, s.z));
    turned = Math.max(turned, Math.abs(s.yaw));
    if (s.phase !== 'idle') {
      assert.equal(v.agent.speed, 0, 'its lane agent waits');
      assert.ok(!collision.blocked(where(v.entity)[0], where(v.entity)[2], v.r * 0.8), 'not shoved into a building');
    }
    if (phases.length === 3 && s.phase === 'idle') break;
  }
  assert.deepEqual(phases, ['sliding', 'standing', 'recovering']);
  assert.ok(far > 0.8, `shoved ${far} m`);
  assert.ok(mine.damage.damage > damage, 'the striker is damaged');
  assert.equal(v.agent.desiredSpeed > 5, true, 'and it drives on');
  for (let i = 0; i < 120; i++) frame(null);
  assert.ok(v.agent.speed > 1, `moving again: ${v.agent.speed}`);
});

test('driving through the cones scatters them; they tumble, come to rest on a side, sleep, and are stood back up later', () => {
  const cones = knocks.props.props.filter((p) => p.spec.kind === 'cone').slice(0, 5);
  put(mine, 2.6, 8, 0, 10);
  let top = 0;
  let awake = 0;
  let spun = 0;
  for (let i = 0; i < 60 * 9; i++) {
    frame(mine, { x: 0, y: i < 150 ? 0.4 : -1 });
    if (i > 150 && Math.abs(mine.state.forwardSpeed) < 0.3) put(mine, mine.state.x, mine.state.z, mine.state.yawRad, 0);
    for (const c of cones) {
      top = Math.max(top, c.body.position[1] - L.standHeight(c.body.position[0], c.body.position[2]));
      spun = Math.max(spun, Math.hypot(c.body.spin[0], c.body.spin[2]));
    }
    awake = Math.max(awake, knocks.counts().awake);
  }
  const moved = cones.filter((c) => Math.hypot(c.body.position[0] - c.home[0], c.body.position[2] - c.home[2]) > 1);
  assert.equal(moved.length, 5, 'every cone in the row was knocked away');
  assert.ok(awake >= 3, `${awake} were moving at once`);
  assert.ok(top > 0.5 && top < 4, `tossed ${top} m up`);
  assert.ok(spun > 3 && spun < 80, `tumbling at up to ${spun} rad/s`);
  assert.equal(knocks.counts().awake, 0, 'all at rest');
  let lying = 0;
  for (const c of cones) {
    const b = c.body;
    const p = b.position;
    assert.ok(b.body.isSleeping, 'asleep in the solver');
    assert.deepEqual([...b.velocity, ...b.spin], [0, 0, 0, 0, 0, 0]);
    // On the ground, on one of its faces: its middle is as high as that face asks.
    const y = p[1] - L.standHeight(p[0], p[2]);
    assert.ok(Math.abs(y - boxHalfHeight(b.rotation, c.half)) < 0.08, `resting on the ground: ${y} m up, lying ${knocks.props.upright(c)}`);
    assert.ok(knocks.props.upright(c) > -0.9, 'not balanced on its point');
    if (Math.abs(knocks.props.upright(c)) < 0.1) lying++;
    assert.ok(knocks.props.displaced(c));
    // Drawn where the body is, the way it lies.
    assert.deepEqual([...c.entity.transform.position], [...p]);
    c.entity.transform.rotationQuaternion.forEach((n, k) => assert.ok(Math.abs(n - b.rotation[k]) < 1e-9, 'drawn turned as the body is'));
  }
  assert.ok(lying >= 3, `${lying} of 5 ended on their side`);
  // The player goes far away for a while.
  put(mine, 70, 70, 0, 0);
  player.x = 80;
  player.z = -80;
  for (let i = 0; i < 60 * (TIDY.afterSec + 1); i++) knocks.update(DT, player, null, true);
  for (const c of cones) {
    assert.deepEqual([...c.body.position].map((n) => Number(n.toFixed(3))), c.home.map((n) => Number(n.toFixed(3))), 'back where it stood');
    assert.ok(knocks.props.upright(c) > 0.9999 && !knocks.props.displaced(c), 'standing');
    assert.equal(c.body.awake, false);
    assert.deepEqual([...c.entity.transform.position], [...c.body.position]);
  }
});

test('a cone cannot come to rest on its point: one that lands there goes over', () => {
  const cone = knocks.props.props.filter((p) => p.spec.kind === 'cone')[6];
  const [x, y, z] = cone.home;
  player.x = x + 5;
  player.z = z;
  // Put there by hand, asleep, the way the solver sometimes leaves the box that stands in for a cone.
  cone.body.body.setRotationQuaternion(1, 0, 0, 0);
  cone.body.body.sleep();
  assert.ok(knocks.props.upright(cone) < -0.99);
  let t = 0;
  for (; t < 6; t += DT) {
    knocks.update(DT, player, null, true);
    if (t > 0.5 && !cone.body.awake) break;
  }
  assert.ok(t < 5, `at rest after ${t} s`);
  assert.ok(Math.abs(knocks.props.upright(cone)) < 0.1, `on its side: ${knocks.props.upright(cone)}`);
  assert.ok(Math.hypot(cone.body.position[0] - x, cone.body.position[2] - z) < 1.5, 'and not far from where it was');
  knocks.props.goHome(cone);
});
