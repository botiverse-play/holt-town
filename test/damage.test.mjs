// Vehicle damage logic: impacts, stages, what a stage costs, which parts come off, ejection, respawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAR_PARTS, DAMAGE, STAGE, applyImpact, carCondition, createDamage, heliCondition, hitSide, impactDamage, partsLostAt,
  respawnCountdown, shouldEject, shouldRespawn, stageFor, tickDamage,
} from '../src/logic/damage.js';
import { createMountState, forceDismount, nearestThing, pressMount } from '../src/logic/mount.js';
import { POWERTRAIN } from '../src/logic/powertrain.js';

/** Hit `state` at `speed`, waiting out the grace time first. Returns a copy of the result. */
function hit(state, speed, side) {
  tickDamage(state, DAMAGE.graceSec + 0.01);
  return { ...applyImpact(state, speed, side) };
}

test('scrapes do nothing; damage grows faster than the impact speed', () => {
  assert.equal(impactDamage(0), 0);
  assert.equal(impactDamage(DAMAGE.minImpact), 0);
  assert.equal(impactDamage(DAMAGE.minImpact - 0.5), 0);
  assert.ok(impactDamage(DAMAGE.minImpact + 0.5) > 0);
  assert.equal(impactDamage(-12), impactDamage(12), 'only the size of the speed counts');
  let last = 0;
  for (let v = 3.5; v <= 25; v += 0.5) {
    assert.ok(impactDamage(v) > last);
    last = impactDamage(v);
  }
  assert.ok(impactDamage(20) > 2 * impactDamage(10) * 1.2, 'twice the speed is much more than twice the damage');
  // Calibration: a town-speed bump is light, the top speed of a car into a wall is heavy but not the end.
  assert.ok(impactDamage(10) > 0.15 && impactDamage(10) < 0.3, `10 m/s: ${impactDamage(10)}`);
  const flatOut = impactDamage(POWERTRAIN.topSpeed);
  assert.ok(flatOut >= DAMAGE.thresholds[2] && flatOut < 1, `top speed: ${flatOut}`);
  // A helicopter is far more fragile, and has its own idea of a scrape.
  assert.ok(impactDamage(8, 'heli') > 2 * impactDamage(8, 'car'));
  assert.equal(impactDamage(2, 'heli'), 0, 'a firm landing is not a crash');
  assert.ok(impactDamage(15, 'heli') >= 1, 'flying into a building at speed ends it');
});

test('stages follow the thresholds and only ever rise', () => {
  assert.equal(stageFor(0), STAGE.sound);
  assert.equal(stageFor(0.09), STAGE.sound);
  assert.deepEqual(DAMAGE.thresholds.map(stageFor), [STAGE.light, STAGE.medium, STAGE.heavy, STAGE.wrecked]);
  assert.equal(stageFor(5), STAGE.wrecked);
  const car = createDamage('car');
  const seen = [];
  let hits = 0;
  while (car.stage < STAGE.wrecked) {
    const r = hit(car, 10);
    assert.ok(r.to >= r.from);
    assert.ok(r.damage > 0);
    seen.push(car.stage);
    assert.ok(++hits < 12);
  }
  assert.deepEqual([...new Set(seen)], [STAGE.light, STAGE.medium, STAGE.heavy, STAGE.wrecked], 'every stage is passed through at town speed');
  assert.ok(hits >= 4 && hits <= 6, `${hits} hits at 10 m/s to wreck a car`);
  assert.equal(car.damage, 1, 'damage is capped');
  // A wreck takes no more damage.
  assert.deepEqual(hit(car, 20), { from: STAGE.wrecked, to: STAGE.wrecked, damage: 0 });
});

test('one crash is one hit: the grace time swallows the bounces that follow', () => {
  const car = createDamage('car');
  assert.ok(applyImpact(car, 9).damage > 0);
  const after = car.damage;
  assert.equal(applyImpact(car, 9).damage, 0);
  tickDamage(car, DAMAGE.graceSec / 2);
  assert.equal(applyImpact(car, 9).damage, 0);
  assert.equal(car.damage, after);
  tickDamage(car, DAMAGE.graceSec);
  assert.ok(applyImpact(car, 9).damage > 0);
  // A scrape neither damages nor starts the grace time.
  const fresh = createDamage('car');
  assert.equal(applyImpact(fresh, 2).damage, 0);
  assert.equal(fresh.grace, 0);
  assert.equal(fresh.hits, 0);
});

test('a single flat-out crash goes straight to heavy', () => {
  const car = createDamage('car');
  const r = hit(car, POWERTRAIN.topSpeed);
  assert.equal(r.from, STAGE.sound);
  assert.equal(r.to, STAGE.heavy);
  assert.equal(hit(car, POWERTRAIN.topSpeed).to, STAGE.wrecked);
});

test('performance: nothing lost until medium, a heavy car is slow, weak and pulls, a wreck is dead', () => {
  const car = createDamage('car');
  assert.deepEqual(carCondition(car), { power: 1, top: 1, pull: 0, dead: false });
  hit(car, 9);
  assert.equal(car.stage, STAGE.light);
  assert.deepEqual(carCondition(car), { power: 1, top: 1, pull: 0, dead: false });
  while (car.stage < STAGE.medium) hit(car, 9, 'left');
  const medium = carCondition(car);
  assert.ok(medium.power < 1 && medium.power > 0.8 && medium.top < 1 && !medium.dead);
  while (car.stage < STAGE.heavy) hit(car, 9);
  const heavy = carCondition(car);
  assert.ok(heavy.power <= 0.6 && heavy.top <= 0.7 && !heavy.dead, JSON.stringify(heavy));
  assert.ok(Math.abs(heavy.pull) > 0.08 && Math.abs(heavy.pull) < 0.3);
  assert.ok(Math.abs(heavy.pull) > Math.abs(medium.pull));
  // Struck on the left, it pulls to the right (negative steer is right in the engine model): away from the hit.
  assert.ok(heavy.pull < 0 && Math.sign(heavy.pull) === Math.sign(medium.pull));
  while (car.stage < STAGE.wrecked) hit(car, 9);
  assert.equal(carCondition(car).dead, true);
  assert.equal(carCondition(car).power, 0);
  // The same object for the same stage and side: nothing is allocated per frame.
  assert.equal(carCondition(car), carCondition(car));
  // Head-on hits pick a side too, and not always the same one.
  const sides = new Set();
  for (let n = 1; n <= 2; n++) {
    const c = createDamage('car');
    for (let i = 0; i < n; i++) hit(c, 5);
    while (c.stage < STAGE.heavy) hit(c, 14);
    sides.add(Math.sign(carCondition(c).pull));
  }
  assert.deepEqual([...sides].sort(), [-1, 1]);
});

test('the helicopter loses lift with damage and its engine at the end', () => {
  const heli = createDamage('heli');
  assert.deepEqual(heliCondition(heli), { lift: 1, yaw: 0, dead: false });
  let last = 1;
  while (heli.stage < STAGE.wrecked) {
    hit(heli, 5);
    const c = heliCondition(heli);
    assert.ok(c.lift <= last);
    last = c.lift;
  }
  assert.equal(heliCondition(heli).dead, true);
  const heavy = createDamage('heli');
  while (heavy.stage < STAGE.heavy) hit(heavy, 4);
  assert.equal(heavy.stage, STAGE.heavy);
  // Hovering takes half of the thrust (the tuning gives 2 g): a heavy helicopter can still do that, barely more.
  assert.ok(heliCondition(heavy).lift * 1.2 > 0.5 && heliCondition(heavy).lift < 0.8);
  assert.ok(heliCondition(heavy).yaw > 0.1);
});

test('which side was hit', () => {
  // The normal points from the obstacle to the car: a wall ahead pushes backward (forward component < 0).
  assert.equal(hitSide(-1, 0), 'front');
  assert.equal(hitSide(1, 0), 'rear');
  assert.equal(hitSide(0, -1), 'left');
  assert.equal(hitSide(0, 1), 'right');
  assert.equal(hitSide(-0.8, 0.6), 'front');
  assert.equal(hitSide(0.3, -0.95), 'left');
});

test('parts: each stage takes more off, the struck end first, nothing twice', () => {
  for (const side of ['front', 'rear', 'left', 'right']) {
    assert.deepEqual(partsLostAt(STAGE.sound, side), []);
    let before = [];
    for (let stage = STAGE.light; stage <= STAGE.wrecked; stage++) {
      const lost = partsLostAt(stage, side);
      assert.equal(new Set(lost).size, lost.length, `duplicates at stage ${stage}`);
      assert.ok(lost.every((p) => CAR_PARTS.includes(p)), lost.join());
      assert.ok(before.every((p) => lost.includes(p)), 'what was lost stays lost');
      assert.ok(lost.length > before.length, `stage ${stage} (${side}) takes nothing new off`);
      before = lost;
    }
    assert.deepEqual([...before].sort(), [...CAR_PARTS].sort(), 'a wreck has lost everything that can come off');
  }
  assert.equal(partsLostAt(STAGE.light, 'front')[0], 'bumperF');
  assert.equal(partsLostAt(STAGE.light, 'rear')[0], 'bumperR');
  assert.equal(partsLostAt(STAGE.light, 'left')[0], 'mirrorL');
  assert.equal(partsLostAt(STAGE.light, 'right')[0], 'mirrorR');
  assert.equal(partsLostAt(STAGE.light, 'front').length, 2, 'light damage is small parts only');
  for (const big of ['hood', 'doorL', 'doorR', 'glass']) {
    assert.ok(!partsLostAt(STAGE.light, 'front').includes(big));
    assert.ok(partsLostAt(STAGE.medium, 'front').includes(big));
  }
  assert.ok(!partsLostAt(STAGE.heavy, 'front').includes('wheel'));
});

test('a wreck puts its rider out once it has slowed, or after a moment; never in the air', () => {
  const car = createDamage('car');
  assert.equal(shouldEject(car, 0), false, 'not a wreck');
  while (car.stage < STAGE.wrecked) hit(car, 15);
  assert.equal(shouldEject(car, 12), false, 'still sliding fast');
  assert.equal(shouldEject(car, DAMAGE.ejectSpeed - 0.1), true);
  assert.equal(shouldEject(car, -(DAMAGE.ejectSpeed - 0.1)), true);
  tickDamage(car, DAMAGE.ejectSec + 0.1);
  assert.equal(shouldEject(car, 12), true, 'time is up');
  car.ejected = true;
  assert.equal(shouldEject(car, 0), false, 'only once');
  const heli = createDamage('heli');
  while (heli.stage < STAGE.wrecked) hit(heli, 12);
  tickDamage(heli, 10);
  assert.equal(shouldEject(heli, 0, false), false, 'falling');
  assert.equal(shouldEject(heli, 0, true), true, 'on the ground');
});

test('a wreck is replaced after half a minute, sooner when the player is far away, never under someone', () => {
  const car = createDamage('car');
  assert.equal(shouldRespawn(car, 500), false, 'not a wreck');
  assert.equal(respawnCountdown(car), 0);
  while (car.stage < STAGE.wrecked) hit(car, 15);
  assert.equal(car.wreckedFor, 0);
  assert.equal(respawnCountdown(car), DAMAGE.respawnSec);
  assert.equal(shouldRespawn(car, 5), false);
  assert.equal(shouldRespawn(car, DAMAGE.farDistance + 1), false, 'even far away it lies for a few seconds');
  tickDamage(car, DAMAGE.farRespawnSec);
  assert.equal(shouldRespawn(car, DAMAGE.farDistance + 1), true);
  assert.equal(shouldRespawn(car, DAMAGE.farDistance - 1), false);
  assert.equal(shouldRespawn(car, DAMAGE.farDistance + 1, false), false, 'the spawn point is taken');
  assert.equal(shouldRespawn(car, DAMAGE.farDistance + 1, true, true), false, 'the player is still inside');
  tickDamage(car, DAMAGE.respawnSec - DAMAGE.farRespawnSec - 1);
  assert.equal(shouldRespawn(car, 5), false);
  assert.ok(respawnCountdown(car) > 0 && respawnCountdown(car) <= 1.01);
  tickDamage(car, 1);
  assert.equal(shouldRespawn(car, 5), true);
  assert.equal(shouldRespawn(car, 5, false), false);
  assert.ok(DAMAGE.respawnSec >= 25 && DAMAGE.respawnSec <= 35);
  // A sound car's clock does not run.
  const sound = createDamage('car');
  tickDamage(sound, 100);
  assert.equal(sound.wreckedFor, 0);
});

test('a wreck cannot be got into, and its rider is put out without being asked', () => {
  const player = { x: 0, z: 0 };
  const wreck = { id: 'a', kind: 'car', x: 1, z: 0, yaw: 0, speed: 0, wrecked: true };
  const sound = { id: 'b', kind: 'car', x: 2.5, z: 0, yaw: 0, speed: 0 };
  assert.equal(nearestThing(player, [wreck]), null);
  assert.equal(nearestThing(player, [wreck, sound]), sound, 'the sound car behind it is offered instead');
  const mount = createMountState();
  assert.equal(pressMount(mount, player, [wreck]), null);
  assert.equal(pressMount(mount, player, [sound]), 'mount');
  // Moving far too fast to step out: forced out anyway.
  assert.equal(forceDismount(mount), true);
  assert.equal(mount.mode, 'foot');
  assert.equal(mount.id, null);
  assert.ok(mount.cooldown > 0.4, 'a pause before the button works again');
  assert.equal(forceDismount(mount), false, 'nothing to do on foot');
});

test('helicopter parts: what took the knock goes first, then glass and doors, then the rotors; a wreck keeps one blade and one skid', async () => {
  const { HELI_PARTS, heliPartsLostAt, heliSag } = await import('../src/logic/damage.js');
  assert.deepEqual(heliPartsLostAt(STAGE.sound), []);
  // A hard landing breaks the skid of the side it leaned to; a wall takes what faced it.
  assert.deepEqual(heliPartsLostAt(STAGE.light, 'landing', 'left'), ['skidL']);
  assert.deepEqual(heliPartsLostAt(STAGE.light, 'landing', 'right'), ['skidR']);
  assert.deepEqual(heliPartsLostAt(STAGE.light, 'wall', 'front'), ['glass']);
  assert.deepEqual(heliPartsLostAt(STAGE.light, 'wall', 'rear'), ['tailRotor']);
  assert.deepEqual(heliPartsLostAt(STAGE.light, 'wall', 'left'), ['doorL']);
  assert.deepEqual(heliPartsLostAt(STAGE.light, 'wall', 'right'), ['doorR']);
  for (const cause of ['landing', 'wall']) {
    for (const side of ['front', 'rear', 'left', 'right']) {
      let before = [];
      for (let stage = STAGE.light; stage <= STAGE.wrecked; stage++) {
        const lost = heliPartsLostAt(stage, cause, side);
        assert.equal(new Set(lost).size, lost.length, 'no part twice');
        for (const name of lost) assert.ok(HELI_PARTS.includes(name), name);
        for (const name of before) assert.ok(lost.includes(name), `${name} stays off at stage ${stage}`);
        before = lost;
      }
      const medium = heliPartsLostAt(STAGE.medium, cause, side);
      for (const name of ['glass', 'doorL', 'doorR']) assert.ok(medium.includes(name));
      // The rotor disc is wider than the body: a wall takes a blade at the second stage already.
      assert.equal(medium.includes('bladeA'), cause === 'wall');
      const heavy = heliPartsLostAt(STAGE.heavy, cause, side);
      assert.ok(heavy.includes('tailRotor') && heavy.includes('bladeA'));
      const wreck = heliPartsLostAt(STAGE.wrecked, cause, side);
      assert.equal(wreck.filter((n) => n.startsWith('blade')).length, 3, 'one blade left');
      assert.equal(wreck.filter((n) => n.startsWith('skid')).length, 1, 'one skid left to lie on');
    }
  }
  // It sits level on two skids, leans onto the side that lost one, and lies on its belly without either.
  assert.deepEqual(heliSag(false, false), { roll: 0, drop: 0 });
  assert.ok(heliSag(true, false).roll < -0.2 && heliSag(false, true).roll > 0.2, 'right side down is positive: the left skid gone leans it left');
  assert.equal(heliSag(true, false).drop, heliSag(false, true).drop);
  assert.ok(heliSag(true, true).roll === 0 && heliSag(true, true).drop > heliSag(true, false).drop);
});

test('helicopter: without its tail rotor it turns against the pedals, whatever else still works', () => {
  for (let stage = STAGE.sound; stage <= STAGE.wrecked; stage++) {
    const state = { ...createDamage('heli'), stage };
    const whole = heliCondition(state);
    const tailless = heliCondition(state, true);
    assert.ok(tailless.yaw >= 0.22 && tailless.yaw >= whole.yaw);
    assert.equal(tailless.lift, whole.lift);
    assert.equal(tailless.dead, whole.dead);
    assert.equal(heliCondition(state, true), tailless, 'the same object every call');
  }
  assert.equal(heliCondition(createDamage('heli')).yaw, 0);
});
