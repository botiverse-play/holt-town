// Crashes end to end: the engine's real vehicle models against the real town colliders report their
// impacts, and the wreck system (parts, debris, dents, glass, smoke, ejection, respawn) runs in a
// real engine scene on the software backend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestScene } from './helpers/engine.mjs';
import { pieceColliders } from './helpers/world.mjs';
import { createCollisionWorld, pushOut } from '../src/logic/collision.js';
import { DAMAGE, HELI_PARTS, STAGE, applyImpact, carCondition, createDamage, heliCondition, impactDamage, tickDamage } from '../src/logic/damage.js';
import { stepCar } from '../src/logic/drive.js';
import { HELI, HELI_TUNING, stepHeli } from '../src/logic/flight.js';
import * as L from '../src/logic/layout.js';
import { POWERTRAIN } from '../src/logic/powertrain.js';

const E = await import('@holtjs/stage/entity');
const { createBicycleDriftState3D, evaluateBicycleDriftStep3D, createHelicopterFlightState3D, evaluateHelicopterFlightStep3D } = E;
const { createCar, driveCar, syncCarVisual } = await import('../src/car.js');
const { DEBRIS, createDebris, obstacleOf } = await import('../src/debris.js');
const { createWrecks, STAGE_NOTES } = await import('../src/wrecks.js');
const { createHeli, syncHeliVisual } = await import('../src/heli.js');

const DEG = Math.PI / 180;
const DT = 1 / 60;
const collision = createCollisionWorld(pieceColliders);
const env = (blockers = []) => ({ collision, blockers, groundAt: L.standHeight, surfaceAt: L.surfaceAt, constrain: L.constrainToDrivable });
const pagoda = pieceColliders.find((c) => c.piece && c.piece.startsWith('pagoda:0'));

/** Drive `state` with `stick` until it strikes something; returns the contact and the speed just before. */
function driveUntilHit(state, stick, e = env(), seconds = 8) {
  const extra = { handbrake: 0, out: { braking: false }, contact: { speed: 0, nx: 0, nz: 0, other: null } };
  for (let t = 0; t < seconds; t += DT) {
    const before = Math.hypot(state.vx, state.vz);
    stepCar(state, DT, stick, e, evaluateBicycleDriftStep3D, extra);
    if (extra.contact.speed > 0.5) return { ...extra.contact, before, extra };
  }
  return null;
}

test('driving into a wall reports the speed along the wall normal; a scrape reports little', () => {
  const car = createBicycleDriftState3D({ x: pagoda.x - 22, z: pagoda.z, yawRad: 90 * DEG }); // facing east, at the pagoda
  const hit = driveUntilHit(car, { x: 0, y: 1 });
  assert.ok(hit, 'reached the wall');
  assert.ok(hit.before > 10, `arrived at ${hit.before} m/s`);
  assert.ok(Math.abs(hit.speed - hit.before) < 1.2, `impact ${hit.speed} of ${hit.before} m/s`);
  assert.ok(hit.nx < -0.9 && Math.abs(hit.nz) < 0.4, `normal points back at the car: ${hit.nx}, ${hit.nz}`);
  assert.equal(hit.other, null, 'a wall, not a vehicle');
  assert.ok(impactDamage(hit.speed) >= DAMAGE.thresholds[0], 'enough to show');
  // Pinned against the wall with the throttle open: no second impact worth the name.
  for (let i = 0; i < 90; i++) {
    stepCar(car, DT, { x: 0, y: 1 }, env(), evaluateBicycleDriftStep3D, hit.extra);
    assert.ok(hit.extra.contact.speed < DAMAGE.minImpact, `pushing at the wall counted as a crash: ${hit.extra.contact.speed}`);
  }
  // Sliding along a wall at a shallow angle: the speed along the normal is a fraction of the road speed.
  const wall = createCollisionWorld([{ kind: 'box', x: 0, z: 100, hx: 200, hz: 1, yaw: 0, top: 5 }]);
  const open = { collision: wall, blockers: [], groundAt: () => 0, surfaceAt: () => L.SURFACE.road };
  const scraper = createBicycleDriftState3D({ x: -100, z: 85, yawRad: 82 * DEG }); // 8 degrees off parallel
  const scrape = driveUntilHit(scraper, { x: 0, y: 1 }, open, 12);
  assert.ok(scrape && scrape.before > 15, 'a fast scrape');
  assert.ok(scrape.speed < scrape.before * 0.3, `scrape ${scrape.speed} of ${scrape.before} m/s`);
  assert.equal(impactDamage(scrape.speed), 0, 'under the threshold');
});

test('hitting another vehicle reports which one', () => {
  const parked = { x: 0, z: 20, r: 0.92, car: { id: 'parked' } };
  const car = createBicycleDriftState3D({ x: 0, z: 40, yawRad: 180 * DEG });
  const hit = driveUntilHit(car, { x: 0, y: 1 }, env([parked]));
  assert.ok(hit && hit.speed > 8);
  assert.equal(hit.other, parked);
  assert.ok(hit.nz > 0.9, 'pushed back the way it came');
});

test('repeated crashes take a car through every stage to a dead engine', () => {
  const damage = createDamage('car');
  const stages = [];
  for (let crash = 0; crash < 30 && damage.stage < STAGE.wrecked; crash++) {
    const car = createBicycleDriftState3D({ x: pagoda.x - 18, z: pagoda.z, yawRad: 90 * DEG });
    const extra = { handbrake: 0, condition: carCondition(damage), out: {}, contact: { speed: 0, nx: 0, nz: 0, other: null } };
    let top = 0;
    for (let t = 0; t < 8; t += DT) {
      stepCar(car, DT, { x: 0, y: 1 }, env(), evaluateBicycleDriftStep3D, extra);
      top = Math.max(top, car.forwardSpeed);
      tickDamage(damage, DT);
      if (extra.contact.speed > 0) applyImpact(damage, extra.contact.speed, 'front');
    }
    stages.push(damage.stage);
    assert.ok(top <= POWERTRAIN.topSpeed + 0.01);
  }
  assert.equal(damage.stage, STAGE.wrecked, `stages: ${stages}`);
  for (let i = 1; i < stages.length; i++) assert.ok(stages[i] >= stages[i - 1]);
  assert.ok(stages.length >= 4, `not in a couple of bumps from an 18 m run-up: ${stages}`);
  // The wreck does not drive.
  const dead = createBicycleDriftState3D({ x: 0, z: 40, yawRad: 180 * DEG });
  const extra = { handbrake: 0, condition: carCondition(damage), out: {}, contact: { speed: 0, nx: 0, nz: 0, other: null } };
  for (let t = 0; t < 2; t += DT) stepCar(dead, DT, { x: 0, y: 1 }, env(), evaluateBicycleDriftStep3D, extra);
  assert.equal(dead.forwardSpeed, 0);
});

const emptyTown = createCollisionWorld([]);
const flyEnv = { collision: emptyTown };
const hover = (x, y, z) => createHelicopterFlightState3D({ x, y, z, yawRad: 0, isGrounded: false });
function fly(state, seconds, input, condition, e = flyEnv) {
  const worst = { impact: 0, landing: 0, nx: 0, nz: 0 };
  for (let t = 0; t < seconds; t += DT) {
    const out = stepHeli(state, DT, input, e, evaluateHelicopterFlightStep3D, HELI_TUNING, condition);
    if (out.impact > worst.impact) Object.assign(worst, { impact: out.impact, nx: out.nx, nz: out.nz });
    worst.landing = Math.max(worst.landing, out.landing);
  }
  return worst;
}
const HANDS_OFF = { climb: 0, forward: 0, turn: 0, bank: 0 };

test('helicopter: a normal landing is gentle, a dead engine falls and lands hard', () => {
  const [x, z] = [-80, 12]; // open grass
  assert.ok(L.groundHeight(x, z) >= 0 && !L.overWater(x, z));
  const ground = Math.max(0, L.groundHeight(x, z));
  const gentle = hover(x, ground + 18, z);
  const landed = fly(gentle, 14, { ...HANDS_OFF, climb: -1 });
  assert.ok(gentle.isGrounded, 'landed');
  assert.ok(landed.landing > 0 && landed.landing < 2.2, `touchdown at ${landed.landing} m/s`);
  assert.equal(impactDamage(landed.landing, 'heli'), 0, 'no damage from a normal landing');

  const dead = createDamage('heli');
  while (dead.stage < STAGE.wrecked) {
    tickDamage(dead, 1);
    applyImpact(dead, 12);
  }
  const falling = hover(x, ground + 18, z);
  const crash = fly(falling, 6, { ...HANDS_OFF, climb: 1 }, heliCondition(dead));
  assert.ok(falling.isGrounded, 'came down although the pilot asked for climb');
  assert.ok(crash.landing > 10, `hit the ground at ${crash.landing} m/s`);
  assert.ok(impactDamage(crash.landing, 'heli') >= 1);
  assert.ok(Math.abs(falling.x - x) < 0.5 && Math.abs(falling.z - z) < 0.5, 'straight down');
});

test('helicopter: heavy damage cannot climb away, and comes down harder than a sound one', () => {
  const [x, z] = [-80, 12];
  const ground = Math.max(0, L.groundHeight(x, z));
  const heavy = createDamage('heli');
  while (heavy.stage < STAGE.heavy) {
    tickDamage(heavy, 1);
    applyImpact(heavy, 4);
  }
  assert.equal(heavy.stage, STAGE.heavy);
  const cond = heliCondition(heavy);
  const sound = hover(x, ground + 20, z);
  const hurt = hover(x, ground + 20, z);
  fly(sound, 3, { ...HANDS_OFF, climb: 1 });
  fly(hurt, 3, { ...HANDS_OFF, climb: 1 }, cond);
  assert.ok(sound.y - (ground + 20) > 10, 'a sound helicopter climbs');
  assert.ok(hurt.y - (ground + 20) < (sound.y - (ground + 20)) * 0.5, `heavy climbed ${hurt.y - ground - 20} m`);
  // It turns by itself: the pilot has to hold pedal against it.
  assert.ok(Math.abs(hurt.yawRad) > 0.3 && Math.abs(sound.yawRad) < 1e-6);
});

test('helicopter: flying into a building reports the impact along the wall normal', () => {
  const wall = createCollisionWorld([{ kind: 'box', x: 0, z: 30, hx: 40, hz: 2, yaw: 0, top: 60 }]);
  const heli = hover(0, 25, 0);
  const worst = fly(heli, 8, { ...HANDS_OFF, forward: 1 }, undefined, { collision: wall });
  assert.ok(worst.impact > 6, `struck at ${worst.impact} m/s`);
  assert.ok(worst.nz < -0.9, 'the wall pushes it back south');
  assert.ok(heli.z <= 28 - HELI.radius + 1e-6, 'not through the wall');
  assert.ok(impactDamage(worst.impact, 'heli') >= DAMAGE.thresholds[1], 'that is at least medium damage');
});

// --- the wreck system in a real scene ---------------------------------------------------------

const { scene } = await createTestScene();
const SPECS = [
  { id: 'car-a', style: 'sedan', color: 0xc0392b, x: 0, z: 40, yaw: 180 },
  { id: 'car-b', style: 'pickup', color: 0x2e86de, x: 30, z: 40, yaw: 0 },
];
const cars = SPECS.map((spec) => createCar(scene, spec));
// The real machine, as src/main.js builds it, standing on a roof.
const heli = createHeli(scene, { piece: { x: -60, z: -40, yaw: 0 }, y: 12 }, emptyTown);
const heliState = heli.state;
heli.surface = { kind: 'deck', floor: 12, landable: true };
const wrecks = createWrecks(scene, { cars, heli, collision, groundAt: L.standHeight });
const foot = { mode: 'foot', id: null };
const farAway = { x: 500, z: 500 };
const frames = (seconds, player = farAway, mount = foot) => {
  let last;
  for (let t = 0; t < seconds; t += DT) {
    last = wrecks.update(DT, player, mount);
    for (const c of cars) syncCarVisual(c, DT, mount.id === c.id);
  }
  return last;
};
const activeParts = (car) => Object.keys(car.parts).filter((n) => car.parts[n].entity.isActive);
const snapshot = (car) => Float32Array.from(car.lower.vertices);
const differs = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > 1e-6);

test('a light crash takes small parts off as debris and dents the body', () => {
  const car = cars[0];
  const pristine = snapshot(car);
  assert.equal(activeParts(car).length, 9, 'bumpers, mirrors, hood, boot, doors, glass');
  // Head-on at 10 m/s: the normal points backward along the car.
  const fx = Math.sin(car.state.yawRad);
  const fz = Math.cos(car.state.yawRad);
  assert.equal(wrecks.hitCar(car, 10, -fx, -fz), STAGE.light);
  assert.equal(car.damage.stage, STAGE.light);
  assert.ok(!car.parts.bumperF.entity.isActive, 'front bumper gone');
  assert.ok(car.parts.bumperR.entity.isActive && car.parts.hood.entity.isActive && car.parts.glass.entity.isActive);
  assert.equal(activeParts(car).length, 7);
  assert.equal(wrecks.counts().live, 2, 'two pieces of debris');
  assert.ok(wrecks.counts().puffs > 0, 'sparks and dust');
  assert.ok(differs(snapshot(car), pristine), 'the body is dented');
  // Only the nose moved: the tail is as it was.
  const v = car.lower.vertices;
  for (let i = 0; i < v.length; i += 8) if (pristine[i + 2] < -1) assert.ok(Math.abs(v[i + 2] - pristine[i + 2]) < 1e-6);
  assert.equal(car.wrecked, false);
  assert.equal(car.drive.condition.dead, false);
});

test('debris falls, comes to rest on the ground, lies flat and is removed after a while', () => {
  frames(0.5);
  const moving = wrecks.debris.pieces.filter((p) => p.live);
  assert.equal(moving.length, 2);
  frames(5);
  for (const p of moving) {
    const pos = p.entity.transform.position;
    const ground = L.standHeight(pos[0], pos[2]);
    assert.ok(p.flat, 'at rest');
    assert.ok(pos[1] - ground < Math.min(...p.half) + 0.03 && pos[1] >= ground, `lies ${pos[1] - ground} m above the ground`);
    assert.ok(Math.hypot(pos[0] - cars[0].state.x, pos[2] - cars[0].state.z) < 15, 'near the crash');
  }
  assert.deepEqual(wrecks.counts().moving, 0);
  frames(DEBRIS.lifeSec);
  assert.equal(wrecks.counts().live, 0, 'cleared away');
  assert.equal(wrecks.counts().puffs, 0);
});

test('a medium crash: hood, boot, doors and glass go; a heavy one smokes and is slow', () => {
  const car = cars[0];
  const fx = Math.sin(car.state.yawRad);
  const fz = Math.cos(car.state.yawRad);
  assert.equal(wrecks.hitCar(car, 10, -fx, -fz), STAGE.medium);
  for (const name of ['hood', 'boot', 'doorL', 'doorR', 'glass']) assert.ok(!car.parts[name].entity.isActive, `${name} still on`);
  assert.equal(wrecks.counts().shardSets, 1, 'the glass shattered');
  assert.ok(car.lamps.front.every((l) => !l.isActive), 'headlamps smashed');
  frames(1);
  assert.ok(wrecks.counts().puffs > 0, 'a wisp of smoke');
  frames(0.5);
  const light = wrecks.counts().puffs;
  wrecks.hitCar(car, 13, -fx, -fz);
  assert.equal(car.damage.stage, STAGE.heavy);
  assert.equal(activeParts(car).length, 0, 'everything that can come off is off');
  assert.ok(car.wheels.every((w) => w.steer.isActive), 'still on four wheels');
  assert.ok(car.drive.condition.top < 0.7 && car.drive.condition.power < 0.6 && Math.abs(car.drive.condition.pull) > 0.05);
  frames(3);
  assert.ok(wrecks.counts().puffs > light * 2, `smoke: ${light} -> ${wrecks.counts().puffs}`);
  assert.equal(wrecks.counts().shardSets, 1);
  frames(6);
  assert.equal(wrecks.counts().shardSets, 0, 'the shards are swept up');
});

test('the debris budget holds however many crashes there are', () => {
  const debris = createDebris(scene, { groundAt: () => 0, collision: emptyTown });
  const part = cars[1].parts.bumperF;
  const first = debris.spawn(part.geometry, part.material, [0, 1, 0], [0, 0, 0, 1], part.half, [1, 2, 0], [1, 1, 1]);
  for (let i = 0; i < DEBRIS.capacity * 3; i++) {
    debris.spawn(part.geometry, part.material, [i, 1, 0], [0, 0, 0, 1], part.half, [1, 2, 0], [1, 1, 1]);
    assert.ok(debris.counts().live <= DEBRIS.capacity);
  }
  assert.equal(debris.counts().live, DEBRIS.capacity);
  assert.equal(debris.pieces.length, DEBRIS.capacity, 'no new entities');
  assert.ok(first.serial > 1, 'the oldest piece was reused');
  // A wall stops a piece: thrown at 9 m/s at a wall 4 m away, it stays on the near side.
  const walled = createDebris(scene, { groundAt: () => 0, collision: createCollisionWorld([{ kind: 'box', x: 5, z: 0, hx: 1, hz: 6, yaw: 0, top: 8 }]) });
  walled.buildWalls(0, 0);
  const thrown = walled.spawn(part.geometry, part.material, [0, 1, 0], [0, 0, 0, 1], part.half, [9, 2, 0], [0, 3, 0]);
  let reach = 0;
  for (let t = 0; t < 6; t += DT) {
    walled.update(DT);
    reach = Math.max(reach, thrown.entity.transform.position[0]);
  }
  assert.ok(reach > 3 && reach < 4.01, `reached x=${reach}`);
  assert.ok(thrown.flat);
});

test('the engine pushes a piece out of every town collider where the town itself would: same shape, same turn', () => {
  // A town collider becomes the engine's obstacle: a box keeps its own yaw, a circle is a cylinder to its top.
  assert.deepEqual(obstacleOf({ kind: 'box', x: 5, z: 2, hx: 1, hz: 6, yaw: 0.3, top: 8 }), { min: [4, -Infinity, -4], max: [6, 8, 8], yaw: 0.3 });
  const post = obstacleOf({ kind: 'circle', x: 5, z: 2, r: 1, top: 8 });
  assert.deepEqual([post.center[0], post.center[2], post.radius, post.center[1] + post.height], [5, 2, 1, 8]);
  assert.equal(obstacleOf({ kind: 'circle', x: 0, z: 0, r: 1 }).height, Infinity);
  // A landing deck is as high as its deck, whatever stands on it: pieces come to rest on the helipad, not over it.
  assert.equal(obstacleOf({ kind: 'box', x: 0, z: 0, hx: 5, hz: 5, top: 3.7, deck: 1.4 }).max[1], 1.4);

  // A ball with no weight and no speed, put near a collider and stepped once, is moved by the engine alone.
  // The town's own answer is pushOut (src/logic/collision.js), which is what stops the player and the cars.
  const ball = scene.createRootEntity('Probe').addComponent(E.DebrisShardScript);
  ball.enabled = false;
  ball.gravity = 0;
  ball.floorY = null;
  ball.radius = 0.3;
  const probe = (c, yaw, x, z) => {
    ball.obstacles = [obstacleOf({ ...c, yaw, top: undefined, deck: undefined })]; // as a wall of any height
    ball.entity.transform.setPosition(x, 1, z);
    ball.settled = false;
    ball.stepShard(DT);
    return ball.entity.transform.position;
  };
  const slanted = (c) => c.kind === 'box' && Math.abs(Math.sin(2 * (c.yaw || 0))) > 1e-3;
  const colliders = [...pieceColliders, { kind: 'box', x: 3, z: -2, hx: 0.5, hz: 4, yaw: 0.5 }, { kind: 'box', x: 3, z: -2, hx: 0.5, hz: 4, yaw: -1.1 }];
  assert.ok(colliders.filter(slanted).length >= 20 && colliders.some((c) => c.kind === 'circle'), 'the real town has slanted and round colliders');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  let pushed = 0;
  let mirrored = 0;
  for (const c of colliders) {
    const reach = (c.kind === 'circle' ? c.r : Math.hypot(c.hx, c.hz)) + 0.5;
    for (let i = 0; i < 40; i++) {
      const x = c.x + rnd() * reach;
      const z = c.z + rnd() * reach;
      const want = pushOut(x, z, ball.radius, c);
      const got = probe(c, c.yaw, x, z);
      assert.ok(Math.hypot(got[0] - want[0], got[2] - want[1]) < 1e-6, `${c.piece ?? c.kind} yaw ${c.yaw}: from (${x}, ${z}) the engine goes to (${got[0]}, ${got[2]}), the town to (${want[0]}, ${want[1]})`);
      if (want[2]) pushed++;
      if (slanted(c)) {
        const other = probe(c, -c.yaw, x, z);
        if (Math.hypot(other[0] - want[0], other[2] - want[1]) > 1e-3) mirrored++;
      }
    }
  }
  assert.ok(pushed > 500, `${pushed} of the spots were inside a collider`);
  assert.ok(mirrored > 100, `turned the other way the engine disagrees (${mirrored} spots): the check tells the two senses apart`);
  ball.entity.destroy();
});

test('debris and the town: a round wall, one at an angle, a low one to fly over, one to land on, a tank top', () => {
  const part = cars[1].parts.bumperF;
  const fly = (wall, position, velocity) => {
    const debris = createDebris(scene, { groundAt: () => 0, collision: createCollisionWorld([wall]) });
    debris.buildWalls(0, 0);
    const piece = debris.spawn(part.geometry, part.material, position, [0, 0, 0, 1], part.half, velocity, [1, 3, 2]);
    let reach = -Infinity;
    for (let t = 0; t < 8; t += DT) {
      debris.update(DT);
      reach = Math.max(reach, piece.entity.transform.position[0]);
    }
    assert.ok(piece.flat, 'at rest');
    return { reach, pos: piece.entity.transform.position, q: piece.entity.transform.rotationQuaternion };
  };
  const flatHeight = Math.min(...part.half);
  // A tree trunk and a wall at 30 degrees stop a piece as they did.
  const tree = fly({ kind: 'circle', x: 5, z: 0, r: 1, top: 8 }, [0, 1, 0], [9, 2, 0]);
  assert.ok(tree.reach > 3 && tree.reach < 4.01, `tree: reached x=${tree.reach}`);
  assert.ok(Math.abs(tree.pos[1] - flatHeight) < 1e-3, 'flat on the ground');
  const slant = fly({ kind: 'box', x: 5, z: 0, hx: 1, hz: 6, yaw: Math.PI / 6, top: 8 }, [0, 1, 0], [9, 2, 0]);
  assert.ok(slant.reach > 3 && slant.reach < 4.4, `slanted wall: reached x=${slant.reach}`);
  // Over a wall it is higher than, it flies on.
  const over = fly({ kind: 'box', x: 5, z: 0, hx: 0.2, hz: 6, yaw: 0, top: 0.3 }, [0, 1.5, 0], [9, 3, 0]);
  assert.ok(over.reach > 6, `over the kerb: reached x=${over.reach}`);
  // Dropped onto a low platform it lies flat on the platform, not in it and not above it.
  const deck = fly({ kind: 'box', x: 0, z: 0, hx: 4, hz: 4, yaw: 0, top: 0.5 }, [0, 2, 0], [0.5, 1, 0.3]);
  assert.ok(Math.abs(deck.pos[1] - 0.5 - flatHeight) < 1e-3, `on the platform: ${deck.pos[1]}`);
  assert.ok(Math.abs(E.evaluateBoxRestHeight3D(deck.q, part.half) - flatHeight) < 1e-3, 'on its flat side');
  // The same on a round one (a tank's top), and on a deck that stands at an angle.
  const tank = fly({ kind: 'circle', x: 0, z: 0, r: 4, top: 0.5 }, [0, 2, 0], [0.5, 1, 0.3]);
  assert.ok(Math.abs(tank.pos[1] - 0.5 - flatHeight) < 1e-3, `on the tank: ${tank.pos[1]}`);
  const turned = fly({ kind: 'box', x: 0, z: 0, hx: 4, hz: 4, yaw: 0.6, top: 0.5 }, [0, 2, 0], [0.5, 1, 0.3]);
  assert.ok(Math.abs(turned.pos[1] - 0.5 - flatHeight) < 1e-3, `on the turned deck: ${turned.pos[1]}`);
});

test('a wreck: dead, burning, puts its driver out, cannot be damaged further', () => {
  const car = cars[0];
  const mount = { mode: 'car', id: car.id };
  const player = { x: car.state.x, z: car.state.z };
  const wall = { kind: 'box', x: car.state.x, z: car.state.z - 30, hx: 30, hz: 1, yaw: 0, top: 6 };
  const town = createCollisionWorld([wall]);
  // Drive it into a wall for real, with the player in it. It is on its last legs: this one finishes it.
  assert.equal(car.damage.stage, STAGE.heavy);
  car.damage.damage = 0.97;
  frames(DAMAGE.graceSec + 0.05);
  let note = null;
  let eject = null;
  let stage = 0;
  for (let t = 0; t < 12 && !eject; t += DT) {
    driveCar(car, DT, { x: 0, y: 1 }, town, []);
    const r = wrecks.update(DT, player, mount);
    note = r.note || note;
    eject = r.eject;
    stage = r.stage;
  }
  assert.equal(car.damage.stage, STAGE.wrecked, 'the crash finished it');
  assert.equal(note, STAGE_NOTES.car[STAGE.wrecked]);
  assert.equal(stage, STAGE.wrecked);
  assert.equal(eject, car, 'the driver is put out');
  assert.equal(car.wrecked, true);
  assert.equal(car.drive.condition.dead, true);
  assert.ok(car.wheels.filter((w) => !w.steer.isActive).length === 1, 'one wheel gone');
  assert.ok(car.sag.drop > 0 && car.sag.roll !== 0, 'it sags onto that corner');
  assert.notEqual(car.paint.color, SPECS[0].color, 'burnt');
  wrecks.ejected(car);
  assert.equal(wrecks.update(DT, player, mount).eject, null, 'only once');
  const where = [car.state.x, car.state.z];
  frames(2, { x: car.state.x + 3, z: car.state.z });
  assert.ok(wrecks.counts().puffs > 15, 'fire and smoke');
  assert.deepEqual([car.state.x, car.state.z], where, 'the wreck stays where it is');
  assert.equal(wrecks.hitCar(car, 20, 0, 1), 0);
});

test('the wreck is replaced by a fresh car at its spawn point after half a minute', () => {
  const car = cars[0];
  const near = { x: car.state.x + 8, z: car.state.z };
  const fresh = snapshot(createCar(scene, { ...SPECS[0], id: 'reference' }));
  frames(DAMAGE.respawnSec - 5, near);
  assert.equal(car.wrecked, true, 'still lying there');
  assert.ok(wrecks.countdown(car) > 0 && wrecks.countdown(car) < 3.1);
  // Someone standing on the spawn point holds it up.
  frames(6, { x: SPECS[0].x + 1, z: SPECS[0].z });
  assert.equal(car.wrecked, true);
  frames(0.1, near);
  assert.equal(car.wrecked, false);
  assert.equal(car.damage.stage, STAGE.sound);
  assert.equal(car.damage.damage, 0);
  assert.deepEqual([car.state.x, car.state.z], [SPECS[0].x, SPECS[0].z]);
  assert.ok(Math.abs(car.state.yawRad - SPECS[0].yaw * DEG) < 1e-9);
  assert.equal(activeParts(car).length, 9);
  assert.ok(car.wheels.every((w) => w.steer.isActive) && car.lamps.front.every((l) => l.isActive) && car.lamps.rear.every((l) => l.isActive));
  assert.ok(!differs(snapshot(car), fresh), 'the dents are out');
  assert.equal(car.paint.color, SPECS[0].color);
  assert.equal(car.drive.condition, undefined);
  assert.deepEqual(car.sag, { pitch: 0, roll: 0, drop: 0 });
  frames(4, near);
  assert.equal(wrecks.counts().puffs, 0, 'the fire is out');
});

test('far from the player a wreck is replaced within seconds', () => {
  const car = cars[1];
  for (let i = 0; i < 3; i++) {
    frames(DAMAGE.graceSec + 0.05);
    wrecks.hitCar(car, 21, 1, 0); // struck on its left side, three times
  }
  assert.equal(car.wrecked, true);
  assert.ok(!car.parts.mirrorL.entity.isActive);
  frames(DAMAGE.farRespawnSec - 1, farAway);
  assert.equal(car.wrecked, true);
  frames(1.2, farAway);
  assert.equal(car.wrecked, false);
});

test('ramming a parked car damages both', () => {
  const [a, b] = cars;
  // Put a just south of b, facing it, and drive.
  a.state.x = b.state.x;
  a.state.z = b.state.z - 22;
  a.state.yawRad = 0;
  const mount = { mode: 'car', id: a.id };
  const blockers = [0, 1, 2].map((i) => ({ x: b.state.x, z: b.state.z + (i - 1) * 1.25, r: 0.92, car: b }));
  for (let t = 0; t < 4; t += DT) {
    driveCar(a, DT, { x: 0, y: 1 }, emptyTown, blockers);
    wrecks.update(DT, { x: a.state.x, z: a.state.z }, mount);
  }
  assert.ok(a.damage.stage >= STAGE.light, `rammer: stage ${a.damage.stage}`);
  assert.ok(b.damage.stage >= STAGE.light, `parked: stage ${b.damage.stage}`);
  assert.ok(!a.parts.bumperF.entity.isActive, 'the rammer lost its front bumper');
  assert.ok(!b.parts.bumperR.entity.isActive, 'the parked car lost its rear bumper');
  assert.ok(a.damage.damage >= b.damage.damage);
  // A pedestrian-sized circle is not a crash.
  wrecks.renew(a, true);
  a.state.z = b.state.z - 30;
  a.state.x = b.state.x + 10;
  a.state.yawRad = 0;
  const walker = [{ x: a.state.x, z: a.state.z + 12, r: 0.35 }];
  for (let t = 0; t < 3; t += DT) {
    driveCar(a, DT, { x: 0, y: 1 }, emptyTown, walker);
    wrecks.update(DT, { x: a.state.x, z: a.state.z }, mount);
  }
  assert.equal(a.damage.stage, STAGE.sound);
});

test('the helicopter: knocks dent it and take its real parts off, a wreck burns, puts the pilot out on the ground, and a new one appears on the pad', () => {
  const on = () => Object.keys(heli.parts).filter((n) => heli.parts[n].entity.isActive);
  const pristine = Float32Array.from(heli.fuselage.vertices);
  const paint = heli.paint.color;
  assert.deepEqual(on().sort(), [...HELI_PARTS].sort(), 'every part the damage rules name is on it');
  const mount = { mode: 'heli', id: 'heli' };
  const player = { x: heliState.x + 30, z: heliState.z };
  heliState.isGrounded = false;
  heliState.y = 40;
  heliState.x = 20;
  heli.contact.impact = 7;
  heli.contact.nx = 1;
  let r = wrecks.update(DT, player, mount);
  assert.ok(heli.damage.stage >= STAGE.light && heli.damage.stage < STAGE.wrecked);
  assert.equal(heli.contact.impact, 0, 'the knock is used up');
  assert.ok(wrecks.counts().live >= 2, 'scrap flies');
  assert.equal(heli.wrecked, false);
  // The wall was on its right (the normal points to its left): that door is what came off, and the side is dented.
  assert.deepEqual(HELI_PARTS.filter((n) => !on().includes(n)), ['doorR']);
  assert.ok(differs(pristine, heli.fuselage.vertices), 'the fuselage is dented');
  frames(DAMAGE.graceSec + 0.1, player, mount);
  heli.contact.impact = 16;
  r = wrecks.update(DT, player, mount);
  assert.equal(heli.damage.stage, STAGE.wrecked);
  assert.equal(r.note, STAGE_NOTES.heli[STAGE.wrecked]);
  assert.equal(heli.wrecked, true);
  assert.equal(heli.condition.dead, true);
  assert.equal(r.eject, null, 'nobody is put out in the air');
  // A wreck has one main blade and one skid left, no glass, no doors, no tail rotor.
  assert.deepEqual(on().sort(), ['bladeD', 'skidL']);
  assert.equal(wrecks.counts().shardSets >= 1, true, 'the windscreen broke into shards');
  frames(4, player, mount);
  assert.equal(wrecks.update(DT, player, mount).eject, null);
  heliState.isGrounded = true;
  heliState.y = 0;
  heli.contact.landing = 14;
  r = wrecks.update(DT, player, mount);
  assert.equal(r.eject, heli);
  wrecks.ejected(heli);
  assert.notEqual(heli.paint.color, paint, 'the hull is burnt');
  // On the ground it lies over on the skid it has left, rotors still.
  for (let i = 0; i < 120; i++) syncHeliVisual(heli, DT, false);
  assert.ok(heli.sag.roll > 0.25, `leaning onto the missing right skid: ${heli.sag.roll}`);
  frames(3, player);
  assert.ok(wrecks.counts().puffs > 15);
  frames(DAMAGE.respawnSec, player);
  assert.equal(heli.wrecked, false);
  assert.deepEqual([heliState.x, heliState.y, heliState.z], [heli.home.x, heli.home.y, heli.home.z]);
  assert.equal(heli.damage.stage, STAGE.sound);
  assert.equal(heli.paint.color, paint);
  assert.equal(on().length, HELI_PARTS.length, 'every part is back');
  assert.ok(!differs(pristine, heli.fuselage.vertices), 'the dents are out');
  assert.equal(heli.sag.roll, 0);
  assert.equal(heli.condition.dead, false);
});

test('the helicopter is solid by its real shape: fuselage, nose, cowl, and a tail boom that can be walked and shot under', async () => {
  const { heliColliders, HELI_GROUND_RADIUS } = await import('../src/heli.js');
  const { footSurface, footWalls, FOOT } = await import('../src/logic/foot.js');
  const { rayCollider } = await import('../src/logic/aim.js');
  const s = heli.state;
  s.x = 100;
  s.y = 3;
  s.z = 50;
  s.yawRad = 0.7;
  const solid = heliColliders(heli);
  assert.equal(heliColliders(heli), solid, 'the same objects every call');
  const at = (lx, lz) => [s.x + lx * Math.cos(s.yawRad) + lz * Math.sin(s.yawRad), s.z - lx * Math.sin(s.yawRad) + lz * Math.cos(s.yawRad)];
  const inWall = (lx, lz, y) => footWalls(y, solid).some((c) => pushOut(...at(lx, lz), FOOT.radius, c)[2]);
  // Beside the fuselage: stopped a body's width from its side, far inside the circle vehicles keep from it.
  assert.ok(inWall(1.2, 0, s.y) && !inWall(1.35, 0, s.y));
  assert.ok(1.35 < HELI_GROUND_RADIUS);
  // Past the nose and past the tail there is room; the tail boom is head high and stops someone walking at it.
  assert.ok(!inWall(0, 2.9, s.y) && inWall(0, 2.5, s.y));
  assert.ok(inWall(0, -2.6, s.y), 'the boom is in the way of a head');
  assert.ok(!inWall(0.7, -2.6, s.y), 'but only the boom: beside it is open');
  assert.ok(!inWall(0, -4.6, s.y));
  // In the air it is over people's heads: nothing of it is a wall to someone on the ground, nor a floor.
  s.y = 20;
  heliColliders(heli);
  assert.ok(!inWall(0, 0, 3) && !inWall(0, -2.6, 3));
  assert.equal(footSurface(...at(0, 0), 3, solid, 3).on, null);
  s.y = 3;
  heliColliders(heli);
  // Its tops can be stood on: the nose from a jump, then the cabin roof, then the engine cowl.
  const nose = footSurface(...at(0, 2.1), s.y + 1.4, solid, s.y);
  const roof = footSurface(...at(0, 1.2), s.y + 2, solid, s.y);
  const cowl = footSurface(...at(0, 0), s.y + 2.4, solid, s.y);
  assert.ok(Math.abs(nose.floor - (s.y + 1.276)) < 1e-6 && Math.abs(roof.floor - (s.y + 1.944)) < 1e-6 && Math.abs(cowl.floor - (s.y + 2.372)) < 1e-6);
  // A ray across it at cabin height stops on the fuselage's side; one across the tail under the boom goes through.
  const dir = [-Math.cos(s.yawRad), 0, Math.sin(s.yawRad)]; // from its left towards its right
  const from = (lz, y) => [at(6, lz)[0], y, at(6, lz)[1]];
  const hit = Math.min(...solid.map((c) => rayCollider(from(0.2, s.y + 1.3), dir, c)));
  assert.ok(Math.abs(hit - (6 - 0.92)) < 1e-6, `stopped on the fuselage: ${hit}`);
  assert.equal(Math.min(...solid.map((c) => rayCollider(from(-2.6, s.y + 0.8), dir, c))), Infinity);
  assert.ok(Math.abs(Math.min(...solid.map((c) => rayCollider(from(-2.6, s.y + 1.5), dir, c))) - (6 - 0.22)) < 1e-6);
});
