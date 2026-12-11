// Collisions end to end in a real engine scene on the software backend: loose bodies behind the
// seam (src/bodies.js), then cars, pedestrians and props meeting each other (src/knocks.js), with the
// engine's real traffic and crowd simulations running. (Cars against the traffic: test/traffic.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestScene } from './helpers/engine.mjs';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld } from '../src/logic/collision.js';
import { KNOCK, MASS, TIDY } from '../src/logic/impact.js';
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
const onAFace = (b) => Math.abs(b.position[1] - E.evaluateBoxRestHeight3D(b.rotation, b.half)) < 0.01 && [1, 0, -1].some((u) => Math.abs(upOf(b) - u) < 0.02);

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
const ambient = createAmbient(scene, { colliders: pieceColliders, signalMaterials: { NS: [], EW: [] } }, { cars, collision, wrecks });
const knocks = createKnocks(scene, { ambient, cars, collision, groundAt: L.standHeight, wrecks });
// The hero: the body on foot, standing in the scene as a chibi (the real one is a skinned model: src/player.js).
const { createFootBody: footBody, resetFootBody: putDown } = await import('../src/logic/foot.js');
const { LOOKS, buildChibi } = await import('../src/character.js');
const player = footBody(70, 0, 60);
const heroChibi = buildChibi(scene, 'Hero', LOOKS[0], { blink: false });
const heroSeen = { fell: 0, landed: 0, stood: 0 };
const hero = knocks.setHero({
  body: player,
  root: heroChibi.root,
  limb: 0.15,
  rag: () => ({ hips: heroChibi.body, head: heroChibi.head, upper_arm_l: heroChibi.armL, upper_arm_r: heroChibi.armR, upper_leg_l: heroChibi.legL, upper_leg_r: heroChibi.legR }),
  fell: () => heroSeen.fell++,
  carried(hips) {
    player.x = hips[0];
    player.z = hips[2];
  },
  landed(x, y, z) {
    heroSeen.landed++;
    putDown(player, x, y, z);
  },
  rising() {},
  stood: () => heroSeen.stood++,
});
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
  ambient.update(DT, { player, mode: car ? 'car' : 'foot', mountId: mount.id });
  // The hero stands in the scene where their body is (src/player.js poses the real one).
  if (!hero.down) heroChibi.root.transform.setPosition(player.x, player.y, player.z);
  knocks.update(DT, player, car, !car, false, cars.flatMap((c) => carBlockers(c).map((b) => ({ kind: 'circle', x: b.x, z: b.z, r: b.r, top: c.state.y + c.height, car: c }))));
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

test('the hero and a pedestrian who walk into each other step out of each other: neither passes through, neither is thrown', () => {
  const w = ambient.people.walkers.find((x) => x.agent.walkwayId === 'garden' && x.knock.phase === 'up');
  put(mine, 70, 70, 0, 0);
  let met = 0;
  let heroGave = 0;
  let theyGave = 0;
  for (let i = 0; i < 400; i++) {
    // Stand right where they are about to walk.
    if (i % 80 === 0) {
      const yaw = w.agent._yawRad;
      putDown(player, w.body.x + Math.sin(yaw) * 0.9, w.body.y, w.body.z + Math.cos(yaw) * 0.9);
    }
    const before = [player.x, player.z, w.body.x, w.body.z];
    frame(null);
    const d = Math.hypot(w.body.x - player.x, w.body.z - player.z);
    assert.ok(d > w.r + hero.r - 0.02, `walked through the hero: ${d}`);
    const mine2 = Math.hypot(player.x - before[0], player.z - before[1]);
    if (d < w.r + hero.r + 0.01) {
      met++;
      heroGave += mine2;
      theyGave += Math.abs(Math.hypot(w.body.x - before[2], w.body.z - before[3]) - w.agent.speed * DT);
    }
    assert.ok(mine2 < 0.1, `nudged, not thrown: ${mine2} at frame ${i}, d ${d}, hero ${player.x},${player.z} from ${before}`);
    // The crowd simulation is told where the body really is, and the figure stands there.
    assert.ok(Math.abs(w.agent._worldX - w.body.x) < 1e-9 && Math.abs(where(w.chibi.root)[0] - w.body.x) < 1e-9);
  }
  assert.ok(met > 5, `they did meet (${met})`);
  assert.ok(heroGave > 0.02, `the hero is moved along by them (${heroGave} m)`);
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
    assert.ok(Math.abs(y - E.evaluateBoxRestHeight3D(b.rotation, c.half)) < 0.08, `resting on the ground: ${y} m up, lying ${knocks.props.upright(c)}`);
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
  for (let i = 0; i < 60 * (TIDY.afterSec + 1); i++) frame(null);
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

// --- on foot ------------------------------------------------------------------------------------

const { FOOT, createFootBody, stepFoot } = await import('../src/logic/foot.js');
const { pushPace } = await import('../src/logic/push.js');

/** Someone on foot in the town, stepped as src/main.js steps the player: walk, push, then the bodies. */
function walker(x, z) {
  const body = createFootBody(x, L.standHeight(x, z), z);
  const env = { near: (px, pz) => [...collision.query(px, pz, 1.4), ...knocks.looseNear(px, pz)], groundAt: L.standHeight, constrain: L.constrainToWalkable };
  const frame = (input) => {
    knocks.walkedInto(body, stepFoot(body, DT, input, env).touched, DT);
    knocks.update(DT, body, null, true);
  };
  return { body, frame };
}

test('walking into each kind of loose prop pushes it along at its own pace, upright, and it stops when let go', () => {
  const north = { move: { x: 0, z: 1 } };
  const seen = {};
  for (const kind of ['cone', 'parcel', 'bin', 'crate']) {
    const prop = knocks.props.props.find((p) => p.spec.kind === kind && p.spec.tier === 0);
    // Open ground in the urban square.
    knocks.bodies.place(prop.body, 27, prop.half[1], -29, 0);
    prop.outlined = false;
    const { body, frame } = walker(27, -30.4);
    const p = prop.body.position;
    for (let i = 0; i < 40; i++) frame(north);
    const from = [p[2], body.z];
    let top = 0;
    for (let i = 0; i < 90; i++) {
      frame(north);
      top = Math.max(top, p[1]);
      assert.ok(p[2] - body.z > prop.half[2] + FOOT.radius - 0.02, `${kind}: never walked into`);
    }
    const pace = (p[2] - from[0]) / 1.5;
    seen[kind] = pace;
    assert.ok(Math.abs((body.z - from[1]) / 1.5 - pace) < 0.1, `${kind}: the walker keeps pace with it`);
    assert.ok(pace > pushPace(prop.mass, FOOT.walkSpeed) * 0.85 && pace <= pushPace(prop.mass, FOOT.walkSpeed) + 0.01, `${kind}: ${pace} m/s`);
    assert.ok(top < prop.half[1] + 0.03 && knocks.props.upright(prop) > 0.99, `${kind}: slid along as it stands`);
    assert.ok(Math.abs(p[0] - 27) < 0.3, `${kind}: straight ahead`);
    for (let i = 0; i < 120; i++) frame({});
    const rest = p[2];
    for (let i = 0; i < 30; i++) frame({});
    assert.ok(Math.abs(p[2] - rest) < 0.01, `${kind}: at rest once let go`);
    knocks.props.goHome(prop);
  }
  assert.ok(seen.cone > seen.parcel && seen.parcel > seen.bin && seen.bin > seen.crate, JSON.stringify(seen));
});

test('a crate pushed against a building stays outside it, on the ground, and holds the walker back; sprinting into one knocks it away', () => {
  const crate = knocks.props.props.find((p) => p.spec.kind === 'crate' && p.spec.tier === 0);
  const wall = collision.colliders.find((c) => c.kind === 'box' && Math.abs(c.yaw || 0) < 0.01 && c.hx > 2 && (c.top ?? 99) > 3 && c.z < -12 && c.x > 6
    && !collision.blocked(c.x, c.z - c.hz - 0.5, 0.45) && !collision.blocked(c.x, c.z - c.hz - 2.5, 1));
  assert.ok(wall, 'a wall with open ground south of it');
  const face = wall.z - wall.hz;
  knocks.bodies.place(crate.body, wall.x, crate.half[1], face - 1.5, 0);
  crate.outlined = false;
  const { body, frame } = walker(wall.x, face - 2.9);
  const p = crate.body.position;
  for (let i = 0; i < 240; i++) {
    frame({ move: { x: 0, z: 1 } });
    assert.ok(p[2] + crate.half[2] < face + 0.05, `in the wall: ${p[2] + crate.half[2] - face}`);
    assert.ok(p[1] < crate.half[1] + 0.05, `squeezed upward: ${p[1]}`);
  }
  assert.ok(Math.abs(p[2] + crate.half[2] - face) < 0.08, 'against the wall');
  assert.ok(Math.abs(p[2] - body.z - (crate.half[2] + FOOT.radius)) < 0.03, 'the walker against the crate');
  // Leaning on it for longer moves neither into the wall (the walker may slip off a corner and past it).
  for (let i = 0; i < 120; i++) {
    frame({ move: { x: 0, z: 1 } });
    assert.ok(p[2] + crate.half[2] < face + 0.05 && p[1] < crate.half[1] + 0.05);
    assert.ok(body.z < face - FOOT.radius + 0.01, 'the walker is not in the wall either');
    assert.ok(Math.hypot(body.x - p[0], body.z - p[2]) > crate.half[2] + FOOT.radius - 0.03, 'nor in the crate');
  }

  // At a run.
  knocks.bodies.place(crate.body, 27, crate.half[1], -29, 0);
  crate.outlined = false;
  const run = walker(27, -35);
  let fastest = 0;
  let slowest = Infinity;
  for (let i = 0; i < 110; i++) {
    const z = run.body.z;
    run.frame({ move: { x: 0, z: 1 }, sprint: true });
    fastest = Math.max(fastest, crate.body.velocity[2]);
    if (crate.body.awake) slowest = Math.min(slowest, (run.body.z - z) / DT);
  }
  assert.ok(fastest > FOOT.sprintSpeed, `knocked away at ${fastest} m/s`);
  assert.ok(slowest > 2 && slowest < FOOT.sprintSpeed, `the runner is checked, not stopped: ${slowest} m/s`);
  assert.ok(p[2] - run.body.z > 1, 'and it lands well ahead');
  knocks.props.goHome(crate);
});

// --- the townsfolk are bodies like the hero's -----------------------------------------------------

const { pushOut } = await import('../src/logic/collision.js');

test('a pedestrian with a crate on their way goes round it; with one right against them, pushes it; never through', () => {
  const w = ambient.people.walkers.filter((x) => x.agent.walkwayId === 'quay' && x.knock.phase === 'up').sort((a, b) => Math.abs(a.body.x) - Math.abs(b.body.x))[0];
  const crate = knocks.props.props.find((p) => p.spec.kind === 'crate' && p.spec.tier === 0);
  putDown(player, 70, 0, 60);
  for (let i = 0; i < 60; i++) frame(null);
  const dir = [Math.sin(w.agent._yawRad), Math.cos(w.agent._yawRad)];
  const at = [w.body.x + dir[0] * 3.2, w.body.z + dir[1] * 3.2];
  knocks.bodies.place(crate.body, at[0], crate.half[1], at[1], 0);
  crate.outlined = false;
  let passed = false;
  for (let i = 0; i < 60 * 9 && !passed; i++) {
    frame(null);
    assert.equal(pushOut(w.body.x, w.body.z, FOOT.radius - 0.02, crate.collider)[2], false, 'inside the crate');
    passed = (w.body.x - at[0]) * dir[0] + (w.body.z - at[1]) * dir[1] > 1;
  }
  assert.ok(passed, 'they got past it');
  assert.ok(Math.hypot(crate.body.position[0] - at[0], crate.body.position[2] - at[1]) < 1, 'without shoving it out of the way');
  // Right against them there is no going round: it is pushed, at less than their own pace.
  for (let i = 0; i < 120; i++) frame(null);
  const d2 = [Math.sin(w.agent._yawRad), Math.cos(w.agent._yawRad)];
  const near = [w.body.x + d2[0] * 0.7, w.body.z + d2[1] * 0.7];
  knocks.bodies.place(crate.body, near[0], crate.half[1], near[1], 0);
  crate.outlined = false;
  let pace = 0;
  for (let i = 0; i < 40; i++) {
    frame(null);
    assert.equal(pushOut(w.body.x, w.body.z, FOOT.radius - 0.02, crate.collider)[2], false, 'inside the crate');
    pace = Math.max(pace, crate.body.velocity[0] * d2[0] + crate.body.velocity[2] * d2[1]);
  }
  assert.ok(Math.hypot(crate.body.position[0] - near[0], crate.body.position[2] - near[1]) > 0.05, 'it was bumped along');
  assert.ok(pace > 0.2 && pace < w.agent.desiredSpeed, `at ${pace} m/s, as the hero would push it at that walk`);
  assert.ok(Math.abs(pace - pushPace(crate.mass, w.agent.desiredSpeed)) < 0.35);
  knocks.props.goHome(crate);
});

test('a crate thrown at the hero knocks the hero down as it does a pedestrian: thrown, lying, rising, up', () => {
  const crate = knocks.props.props.find((p) => p.spec.kind === 'crate' && p.spec.tier === 0);
  const w = ambient.people.walkers.find((x) => x.agent.walkwayId === 'garden' && x.knock.phase === 'up');
  const fellBy = (person, body, dx, dz) => {
    knocks.bodies.place(crate.body, body.x - dx * 2.4, body.y + 0.6, body.z - dz * 2.4, 0);
    crate.outlined = false;
    knocks.bodies.kick(crate.body, dx * 10, 0.6, dz * 10);
    const seen = [];
    for (let i = 0; i < 60 * 14; i++) {
      frame(null);
      if (seen.at(-1) !== person.knock.phase) seen.push(person.knock.phase);
      if (seen.length > 1 && person.knock.phase === 'up') break;
    }
    return seen;
  };
  putDown(player, 27, 0, -29);
  for (let i = 0; i < 5; i++) frame(null);
  assert.deepEqual(fellBy(hero, player, 0, 1), ['up', 'flying', 'lying', 'rising', 'up']);
  assert.deepEqual(heroSeen, { fell: 1, landed: 1, stood: 1 });
  assert.ok(Math.hypot(player.x - 27, player.z + 29) > 0.5, 'the body is where the hero came to lie');
  putDown(player, 70, 0, 60);
  assert.deepEqual(fellBy(w, w.body, 1, 0), ['up', 'flying', 'lying', 'rising', 'up']);
  // A cone is too light to knock anyone down.
  const cone = knocks.props.props.find((p) => p.spec.kind === 'cone');
  putDown(player, 27, 0, -29);
  for (let i = 0; i < 5; i++) frame(null);
  knocks.bodies.place(cone.body, 27, 0.5, -31, 0);
  knocks.bodies.kick(cone.body, 0, 0.4, 12);
  for (let i = 0; i < 90; i++) frame(null);
  assert.equal(hero.knock.phase, 'up');
  knocks.props.goHome(cone);
  knocks.props.goHome(crate);
});
