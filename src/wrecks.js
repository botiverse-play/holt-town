// Vehicle damage, as it is seen: impacts are turned into damage (src/logic/damage.js), and each stage
// into what the player sees - parts thrown off as debris, the body dented by the engine's impact
// deformation, the glass shattered by its Voronoi fracture, smoke and fire, a sagging burnt wreck -
// and, after a while, a fresh vehicle back at its spawn point.
import { fractureGeometry3D, spawnVoronoiDebris3D, PhysicalMaterial3D, createBoxGeometry } from '@holtjs/stage/entity';
import { dentCar, removeCarPart, restoreCar } from './car.js';
import { createDebris } from './debris.js';
import { dentHeli, heliHas, removeHeliPart, restoreHeli } from './heli.js';
import { createPuffLayer } from './puffs.js';
import { CAR_FIT } from './logic/drive.js';
import {
  DAMAGE, STAGE, applyImpact, carCondition, createDamage, heliCondition, heliPartsLostAt, hitSide, partsLostAt, respawnCountdown,
  shouldEject, shouldRespawn, tickDamage,
} from './logic/damage.js';
import { PUFF, emitCount } from './logic/puffs.js';
import { heliSpeed } from './logic/flight.js';

/** What the driver is told when the vehicle they are in gets worse. */
export const STAGE_NOTES = {
  car: [null, null, '车门和引擎盖飞了 · 玻璃碎了', '引擎冒烟：跑不快了，还会跑偏', '车报废了 · 半分钟后原处会有一辆新的'],
  heli: [null, null, '机身受损', '旋翼受损：升力不足，快找平地降落', '引擎停了！· 半分钟后停机坪会有一架新的'],
};

/** Glass shards: how many pieces each car's glass breaks into, how long they lie about, how many sets at once. */
const GLASS = { fragments: 16, scale: 0.55, lifeSec: 7, maxSets: 3 };
/** Pedestrians are small circles: bumping into one is not a crash. */
const MIN_CRASH_RADIUS = 0.55;
const CHARRED = 0x1b1a19;

export function createWrecks(scene, { cars, heli, collision, groundAt }) {
  const debris = createDebris(scene, { groundAt, collision });
  const puffs = createPuffLayer(scene, 160);
  const shardSets = [];
  const scrap = {
    geometry: createBoxGeometry(0.5, 0.05, 0.32, 0.01),
    material: new PhysicalMaterial3D({ color: 0x8d949c, roughness: 0.5, metalness: 0.6 }),
    half: [0.25, 0.025, 0.16],
  };
  const cutGlass = new PhysicalMaterial3D({ color: 0x9fb4c4, roughness: 0.2, metalness: 0.3 });

  // Cars of one style share their glass (src/car.js), and so the pieces it breaks into.
  const glassCuts = new Map();
  /** Give a car what it needs to be damaged. Every car in `cars` now, and any that joins later. */
  function adopt(car) {
    car.damage = createDamage('car');
    car.smoke = { acc: 0 };
    car.flame = { acc: 0 };
    // Cut the glass up once, now: shattering it in a crash then costs nothing.
    const glass = car.parts.glass.geometry;
    if (!glassCuts.has(glass)) {
      glassCuts.set(glass, fractureGeometry3D(glass, {
        fragmentCount: GLASS.fragments,
        seed: 4099 + glassCuts.size * 131,
        cutMaterialIndex: 1,
        recenterFragments: true,
      }));
    }
    car.glassFragments = glassCuts.get(glass);
  }
  for (const car of cars) adopt(car);
  heli.damage = createDamage('heli');
  heli.smoke = { acc: 0 };
  heli.flame = { acc: 0 };
  heli.glassFragments = fractureGeometry3D(heli.parts.glass.geometry, { fragmentCount: GLASS.fragments, seed: 5501, cutMaterialIndex: 1, recenterFragments: true });

  // Effects do not need to repeat between runs, but must not allocate: a small xorshift.
  let seed = 0x2f6e2b1;
  function rnd() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed / 4294967296;
  }
  const pos = [0, 0, 0];
  const rot = [0, 0, 0, 1];
  const vel = [0, 0, 0];
  const spin = [0, 0, 0];
  const report = { note: null, eject: null, stage: 0 };

  /** Throw `part` (see `detachable` in src/car.js) from where it sits, carried along at (vx, vz). */
  function throwPart(part, cx, cz, vx, vz, vigour) {
    const t = part.entity.transform;
    t.getWorldPosition(pos);
    t.getWorldRotationQuaternion(rot);
    const ox = pos[0] - cx;
    const oz = pos[2] - cz;
    const od = Math.hypot(ox, oz) || 1;
    const out = (1.2 + rnd() * 2.2) * vigour;
    vel[0] = vx + (ox / od) * out + (rnd() - 0.5) * 1.5;
    vel[1] = (2.2 + rnd() * 2.8) * vigour;
    vel[2] = vz + (oz / od) * out + (rnd() - 0.5) * 1.5;
    for (let i = 0; i < 3; i++) spin[i] = (rnd() - 0.5) * 14;
    debris.spawn(part.geometry, part.material, pos, rot, part.half, vel, spin);
  }

  /** Break the glass `part` just taken off `thing` (a car, the helicopter) into shards that leave at (vx, vz). */
  function shatterGlass(thing, part, vx, vz) {
    if (!part) return;
    const t = part.entity.transform;
    t.getWorldPosition(pos);
    t.getWorldRotationQuaternion(rot);
    while (shardSets.length >= GLASS.maxSets) shardSets.shift().container.destroy();
    const set = spawnVoronoiDebris3D(
      scene,
      part.geometry,
      part.material,
      {
        name: `Glass:${thing.id}`,
        position: pos,
        rotationQuaternion: rot,
        // Sixteen cells of a whole glasshouse are blocks, not shards: drawn at half size they read as glass.
        scale: GLASS.scale,
        cutMaterial: cutGlass,
        radialImpulse: 3.2,
        upwardImpulse: 2.4,
        angularSpeed: 7,
        floorY: groundAt(thing.state.x, thing.state.z),
        restitution: 0.3,
        castShadow: false,
      },
      thing.glassFragments,
    );
    // The shards leave with the vehicle's speed, not from a standstill.
    for (const s of set.shardScripts) {
      s.linearVelocity[0] += vx;
      s.linearVelocity[2] += vz;
    }
    shardSets.push({ container: set.container, age: 0 });
  }

  /** Take everything off `car` that is gone at its stage, after a hit on `side` that left it moving at (vx, vz). */
  function shedParts(car, side, vx, vz) {
    const s = car.state;
    let thrown = 0;
    for (const name of partsLostAt(car.damage.stage, side)) {
      if (name === 'glass') {
        shatterGlass(car, removeCarPart(car, 'glass'), vx, vz);
      } else if (name === 'wheel') {
        // A front wheel, on the side the car pulls to: the tyre rolls away and the body drops onto that corner.
        const left = car.damage.pullSide >= 0;
        const w = car.wheels[left ? 0 : 1];
        if (!w.steer.isActive) continue;
        throwPart(w.tyre, s.x, s.z, vx, vz, 0.8);
        w.steer.isActive = false;
        car.sag.roll = left ? -0.07 : 0.07;
        car.sag.pitch = 0.05;
        car.sag.drop = 0.05;
        thrown++;
      } else {
        const part = removeCarPart(car, name);
        if (!part) continue;
        throwPart(part, s.x, s.z, vx, vz, 1);
        thrown++;
      }
    }
    return thrown;
  }

  /** Sparks and dust where something struck, at height `y`. */
  function burst(x, y, z, strength) {
    puffs.emit(PUFF.spark, Math.round(6 + strength * 14), x, y, z);
    puffs.emit(PUFF.dust, Math.round(3 + strength * 6), x, y - 0.2, z);
  }

  /**
   * `car` was struck at `speed` m/s along the world normal (nx, nz), which points from the obstacle
   * to the car. Returns the stage it is left in if that changed, else 0.
   */
  function hitCar(car, speed, nx, nz) {
    const s = car.state;
    const fx = Math.sin(s.yawRad);
    const fz = Math.cos(s.yawRad);
    const forward = nx * fx + nz * fz;
    const left = nx * fz - nz * fx;
    const side = hitSide(forward, left);
    const res = applyImpact(car.damage, speed, side);
    if (res.damage <= 0) return 0;
    const to = res.to;
    const changed = to > res.from;
    // Where on the outline it struck, in the world.
    const reach = Math.min(CAR_FIT.width / 2 / Math.max(1e-3, Math.abs(left)), CAR_FIT.length / 2 / Math.max(1e-3, Math.abs(forward)));
    const px = s.x - nx * reach;
    const pz = s.z - nz * reach;
    burst(px, s.y + 0.55, pz, Math.min(1, res.damage * 2.5));
    dentCar(car, left, forward, Math.min(0.42, 0.05 + res.damage * 0.55 + (to >= STAGE.medium ? 0.08 : 0)), rnd() * 2 - 1);
    if (changed) {
      debris.buildWalls(s.x, s.z);
      // Parts carry on the way the car was going: what is left of its speed, plus some of what the obstacle took.
      shedParts(car, side, s.vx * 0.7 - nx * speed * 0.25, s.vz * 0.7 - nz * speed * 0.25);
      if (to >= STAGE.medium) for (const lamp of car.lamps[forward <= 0 ? 'front' : 'rear']) lamp.isActive = false;
      if (to >= STAGE.heavy) for (const lamp of car.lamps.front) lamp.isActive = false;
      car.drive.condition = carCondition(car.damage);
      if (to >= STAGE.wrecked) {
        car.wrecked = true;
        car.paint.color = CHARRED;
        car.paint.roughness = 0.9;
        car.paint.metalness = 0.1;
        for (const lamp of car.lamps.rear) lamp.isActive = false;
      }
    }
    return changed ? to : 0;
  }

  /**
   * The helicopter struck something at `speed` m/s, at world point (x, y, z): a wall, with the contact
   * normal (nx, nz) pointing from it to the machine, or (no normal) the ground it came down on.
   * Returns the new stage if it changed, else 0.
   */
  function hitHeli(speed, x, y, z, nx = 0, nz = 0) {
    const s = heli.state;
    const wall = nx !== 0 || nz !== 0;
    const fx = Math.sin(s.yawRad);
    const fz = Math.cos(s.yawRad);
    const forward = nx * fx + nz * fz;
    const left = nx * fz - nz * fx;
    // A landing breaks the skid of the side it leaned to (either, when it came down level).
    const side = wall ? hitSide(forward, left) : s.rightBankRad > 0.02 ? 'right' : s.rightBankRad < -0.02 ? 'left' : heli.damage.hits % 2 ? 'right' : 'left';
    const res = applyImpact(heli.damage, speed, side);
    if (res.damage <= 0) return 0;
    burst(x, y, z, Math.min(1, res.damage * 2));
    debris.buildWalls(s.x, s.z);
    dentHeli(heli, wall ? left : 0, wall ? forward : 0, Math.min(0.4, 0.06 + res.damage * 0.5), rnd() * 2 - 1);
    // Scrap off the skin, however light the knock.
    const pieces = Math.min(4, 1 + Math.round(res.damage * 6));
    for (let i = 0; i < pieces; i++) {
      pos[0] = s.x + (rnd() - 0.5) * 2;
      pos[1] = s.y + 0.6 + rnd() * 1.2;
      pos[2] = s.z + (rnd() - 0.5) * 2;
      rot[0] = 0;
      rot[1] = Math.sin(i);
      rot[2] = 0;
      rot[3] = Math.cos(i);
      vel[0] = s.vx * 0.5 + (rnd() - 0.5) * 6;
      vel[1] = 1.5 + rnd() * 3;
      vel[2] = s.vz * 0.5 + (rnd() - 0.5) * 6;
      for (let k = 0; k < 3; k++) spin[k] = (rnd() - 0.5) * 16;
      debris.spawn(scrap.geometry, scrap.material, pos, rot, scrap.half, vel, spin);
    }
    if (res.to === res.from) return 0;
    // The parts that are gone at this stage leave the way the machine was going.
    const vx = s.vx * 0.7 - nx * speed * 0.25;
    const vz = s.vz * 0.7 - nz * speed * 0.25;
    for (const name of heliPartsLostAt(res.to, wall ? 'wall' : 'landing', side)) {
      const part = removeHeliPart(heli, name);
      if (!part) continue;
      if (name === 'glass') shatterGlass(heli, part, vx, vz);
      // A blade leaves a turning rotor a good deal faster than a door leaves a fuselage.
      else throwPart(part, s.x, s.z, vx, vz, name.startsWith('blade') ? 1 + heli.rotorPower * 2 : 1);
    }
    heli.condition = heliCondition(heli.damage, !heliHas(heli, 'tailRotor'));
    if (res.to >= STAGE.wrecked) {
      heli.wrecked = true;
      heli.paint.color = CHARRED;
      heli.paint.roughness = 0.9;
      heli.paint.metalness = 0.1;
    }
    return res.to;
  }

  /** Smoke and fire for a vehicle at its stage, from (x, y, z), moving at (vx, vz). */
  function fume(thing, x, y, z, vx, vz, dt) {
    const d = thing.damage;
    if (d.stage < STAGE.medium) return;
    if (d.stage < STAGE.wrecked) {
      const n = emitCount(thing.smoke, d.stage >= STAGE.heavy ? 12 : 3, dt);
      if (n > 0) puffs.emit(PUFF.smoke, n, x, y, z, vx * 0.6, 0, vz * 0.6);
      return;
    }
    // A wreck burns hard at first and smoulders after.
    const fresh = d.wreckedFor < DAMAGE.respawnSec * 0.6;
    const flames = emitCount(thing.flame, fresh ? 16 : 6, dt);
    if (flames > 0) puffs.emit(PUFF.fire, flames, x, y - 0.1, z, vx * 0.6, 0, vz * 0.6);
    const soot = emitCount(thing.smoke, fresh ? 8 : 4, dt);
    if (soot > 0) puffs.emit(PUFF.soot, soot, x, y + 0.6, z, vx * 0.6, 0, vz * 0.6);
  }

  /** A fresh vehicle in place of `thing`: at its spawn point, or for a car at `home` ({ x, z, yaw in degrees }). */
  function renew(thing, isCar, home) {
    if (isCar) restoreCar(thing, home);
    else restoreHeli(thing);
    const fresh = createDamage(thing.damage.kind);
    Object.assign(thing.damage, fresh);
    thing.smoke.acc = 0;
    thing.flame.acc = 0;
  }

  /** Whether the spawn point of `thing` is free of the player and of every other vehicle. */
  function spawnClear(thing, home, player) {
    // The helicopter's pad is on a roof: only someone right under its skids is in the way.
    const r = thing === heli ? 2.5 : DAMAGE.clearRadius;
    if (Math.hypot(player.x - home.x, player.z - home.z) < r) return false;
    for (const c of cars) if (c !== thing && Math.hypot(c.state.x - home.x, c.state.z - home.z) < r) return false;
    return thing === heli || Math.hypot(heli.state.x - home.x, heli.state.z - home.z) > r || heli.surface.kind === 'deck';
  }

  /**
   * Once a frame, after the driven vehicle has been stepped and before the vehicles are drawn.
   *   player    { x, z }
   *   mount     the mount state: { mode, id }
   * Returns (the same object every call) { note, eject, stage }: a line to tell the driver, the
   * vehicle the player has to be put out of now (call `ejected(thing)` once that is done), and the
   * stage of the vehicle the player is in (0 on foot).
   */
  function update(dt, player, mount) {
    report.note = null;
    report.eject = null;
    report.stage = 0;

    for (const car of cars) {
      const mine = mount.id === car.id;
      if (mine && car.contact.speed > 0) {
        const { speed, nx, nz, other } = car.contact;
        car.contact.speed = 0;
        if (!other || other.r >= MIN_CRASH_RADIUS) {
          const to = hitCar(car, speed, nx, nz);
          // A car that was traffic has no spawn point to come back to.
          if (to) report.note = to >= STAGE.wrecked && car.ai ? '车报废了' : STAGE_NOTES.car[to];
          // The parked car that was struck takes the knock too.
          // (src/knocks.js works out each one's share of the blow; without it both take the full speed.)
          if (other && other.car && other.car !== car) hitCar(other.car, car.contact.otherSpeed ?? speed, -nx, -nz);
        }
      }
      const d = tickDamage(car.damage, dt);
      if (d.stage >= STAGE.medium) {
        const s = car.state;
        const fx = Math.sin(s.yawRad);
        const fz = Math.cos(s.yawRad);
        fume(car, s.x + fx * 1.35, s.y + 0.95, s.z + fz * 1.35, s.vx, s.vz, dt);
      }
      if (mine) {
        report.stage = d.stage;
        if (shouldEject(d, car.state.forwardSpeed)) report.eject = car;
      } else if (d.stage >= STAGE.wrecked && !car.ai) {
        // (A wreck that was a traffic car is cleared away by src/traffic.js instead.)
        const far = Math.hypot(player.x - car.state.x, player.z - car.state.z);
        if (shouldRespawn(d, far, spawnClear(car, car.spec, player))) renew(car, true);
      }
    }

    {
      const mine = mount.id === heli.id;
      const s = heli.state;
      const c = heli.contact;
      if (mine && (c.impact > 0 || c.landing > 0)) {
        const wall = c.impact >= c.landing;
        const to = wall ? hitHeli(c.impact, s.x - c.nx * 2, s.y + 1, s.z - c.nz * 2, c.nx, c.nz) : hitHeli(c.landing, s.x, s.y + 0.2, s.z);
        // A wreck that comes down hard: no more damage to do, but it shows.
        if (heli.damage.stage >= STAGE.wrecked && !to && c.landing > 3) burst(s.x, s.y + 0.3, s.z, 1);
        if (to) report.note = STAGE_NOTES.heli[to];
        c.impact = 0;
        c.landing = 0;
      }
      const d = tickDamage(heli.damage, dt);
      if (d.stage >= STAGE.medium) fume(heli, s.x, s.y + 1.7, s.z, s.vx, s.vz, dt);
      if (mine) {
        report.stage = d.stage;
        if (shouldEject(d, heliSpeed(s), s.isGrounded)) report.eject = heli;
      } else if (d.stage >= STAGE.wrecked) {
        const far = Math.hypot(player.x - s.x, player.z - s.z);
        if (shouldRespawn(d, far, spawnClear(heli, heli.home, player))) renew(heli, false);
      }
    }

    debris.update(dt);
    puffs.update(dt);
    for (let i = shardSets.length - 1; i >= 0; i--) {
      const set = shardSets[i];
      set.age += dt;
      if (set.age >= GLASS.lifeSec) {
        set.container.destroy();
        shardSets.splice(i, 1);
      }
    }
    return report;
  }

  return {
    update,
    /** The rider has been put out of `thing`. */
    ejected(thing) {
      thing.damage.ejected = true;
    },
    hitCar,
    hitHeli,
    renew,
    adopt,
    debris,
    puffs,
    /** For the boot check and tests: counts of what is alive. */
    counts: () => ({ ...debris.counts(), puffs: puffs.pool.count, shardSets: shardSets.length }),
    countdown: (thing) => respawnCountdown(thing.damage),
  };
}
