// Weapons: the three there are, lying about town to be picked up, the one in the hand, and the
// slingshot's pellets. What is carried and the arithmetic of a shot are in src/logic/weapons.js; the
// blows are moves in src/logic/combat.js.
//
// Engine parts: the held weapon is a child of the character's right-hand bone (found with
// detectHumanoidBoneMap, attached with attachToHumanoidSocket), so it follows every swing by itself;
// the pellets are a ProjectileSystem3D pool stepped with stepProjectiles3D (gravity, sphere targets, a
// segment collider for walls, the ground), aimed with solveBallisticLaunchVelocity3D: at the target a
// quick shot picks for itself, or at the point the crosshair is on (src/logic/aim.js).
import {
  MeshRenderer,
  PhysicalMaterial3D,
  ProjectileSystem3D,
  attachToHumanoidSocket,
  createBoxGeometry,
  createCylinderGeometry,
  createSphereGeometry,
  detectHumanoidBoneMap,
  fireProjectile3D,
  solveBallisticLaunchVelocity3D,
  stepProjectiles3D,
} from '@holtjs/stage/entity';
import { aimCarry, lobElevation } from './logic/aim.js';
import { standHeight } from './logic/layout.js';
import {
  WEAPONS, createInventory, cycleSlot, dropHeld, heldWeapon, launchVelocity, nearestPickup, passHeight, pickUp, selectSlot, shotTarget,
  solidAt,
} from './logic/weapons.js';

/** Where weapons lie: [id, x, z]. A taken one is put out again after RESTOCK seconds. */
export const SITES = [
  ['sword', -5.9, 12.2], ['bat', -7.3, 11.6], ['sling', -8.7, 12.2], // in front of the spawn
  ['sword', -27.7, 40.6], ['bat', -25.1, 40.6], // the dojo yard, between the dummies and the targets
  ['sling', -17.2, -15.2], // market square
  ['bat', 22.4, -17.5], // urban block
  ['sling', 1.2, 57.2], // quay
];
const RESTOCK = 20;
/** Weapons put down by the player that lie about at once; the oldest goes when there are more. */
const MAX_DROPPED = 3;
/** Pellets in the air at once. */
const MAX_PELLETS = 12;
const PELLET_SIZE = 0.07;
const FLOAT_Y = 0.55;

/**
 * How each sits in the hand, in metres and radians in the hand bone's frame (its +Y runs on from the
 * forearm): `at` is where the grip is, `turn` tips the weapon up out of the line of the forearm.
 * `carry` is the right arm's pose while it is held (a wrist direction in body space: +X left, +Z ahead).
 */
const HOLD = {
  sword: { at: [0, 0.08, 0.02], turn: [0.85, 0, 0], carry: { dir: [-0.3, -0.62, 0.72], straight: 0.66 } },
  bat: { at: [0, 0.08, 0.02], turn: [1, 0, 0], carry: { dir: [-0.34, -0.66, 0.66], straight: 0.66 } },
  sling: { at: [0, 0.08, 0.02], turn: [1.25, 0, 0], carry: { dir: [-0.26, -0.5, 0.82], straight: 0.72 } },
};

let kit = null;
function looks() {
  if (kit) return kit;
  const mat = (color, roughness = 0.7, glow = 0) =>
    new PhysicalMaterial3D({ color, roughness, metalness: 0.02, emissive: glow ? color : 0x000000, emissiveIntensity: glow });
  kit = {
    wood: mat(0xb9844c, 0.62),
    dark: mat(0x5b3a22, 0.75),
    ash: mat(0xdcb983, 0.55),
    tape: mat(0x2b2f38, 0.85),
    red: mat(0xc23b2a, 0.6),
    ring: mat(0xffb84a, 0.5, 0.9),
    pellet: mat(0xe9e4d8, 0.5, 0.35),
    grip: createCylinderGeometry(0.02, 0.022, 0.2, 10),
    pommel: createSphereGeometry(0.03, 10, 8),
    guard: createBoxGeometry(0.17, 0.03, 0.05, 0.01),
    blade: createBoxGeometry(0.056, 0.74, 0.022, 0.009),
    barrel: createCylinderGeometry(0.043, 0.019, 0.78, 14),
    cap: createSphereGeometry(0.043, 12, 8),
    knob: createCylinderGeometry(0.031, 0.031, 0.026, 12),
    wrap: createCylinderGeometry(0.0215, 0.0205, 0.19, 10),
    handle: createCylinderGeometry(0.021, 0.024, 0.17, 10),
    prong: createCylinderGeometry(0.014, 0.017, 0.15, 8),
    band: createBoxGeometry(0.125, 0.012, 0.012),
    pouch: createBoxGeometry(0.04, 0.032, 0.016, 0.004),
    ringDisc: createCylinderGeometry(0.4, 0.4, 0.012, 28),
    ball: createSphereGeometry(1, 10, 8),
  };
  return kit;
}

function part(parent, name, geo, mat, x, y, z, shadow = false) {
  const e = parent.createChild(name);
  e.transform.setPosition(x, y, z);
  const mr = e.addComponent(MeshRenderer);
  mr.geometry = geo;
  mr.material = mat;
  mr.castShadow = shadow;
  mr.receiveShadow = true;
  return e;
}

/** Each weapon from rounded boxes, cylinders and spheres: the grip at the origin, the business end along +Y. */
const BUILD = {
  sword(root, shadow) {
    const k = looks();
    part(root, 'Grip', k.grip, k.dark, 0, 0, 0);
    part(root, 'Pommel', k.pommel, k.wood, 0, -0.115, 0);
    part(root, 'Guard', k.guard, k.dark, 0, 0.115, 0);
    part(root, 'Blade', k.blade, k.wood, 0, 0.5, 0, shadow);
  },
  bat(root, shadow) {
    const k = looks();
    part(root, 'Barrel', k.barrel, k.ash, 0, 0.29, 0, shadow);
    part(root, 'Cap', k.cap, k.ash, 0, 0.68, 0);
    part(root, 'Knob', k.knob, k.ash, 0, -0.108, 0);
    part(root, 'Wrap', k.wrap, k.tape, 0, 0, 0);
  },
  sling(root, shadow) {
    const k = looks();
    part(root, 'Handle', k.handle, k.dark, 0, 0, 0, shadow);
    part(root, 'ProngL', k.prong, k.dark, 0.047, 0.145, 0).transform.setRotationEuler(0, 0, -0.36);
    part(root, 'ProngR', k.prong, k.dark, -0.047, 0.145, 0).transform.setRotationEuler(0, 0, 0.36);
    part(root, 'Band', k.band, k.red, 0, 0.205, -0.02);
    part(root, 'Pouch', k.pouch, k.tape, 0, 0.205, -0.03);
  },
};

/**
 * `player` is the body from src/player.js, `collision` the town's static collision world.
 * `onChange(inventory)` is called whenever what is carried or held changes (assign it later).
 */
export function createWeapons({ scene, player, collision }) {
  const { hero } = player;
  const inventory = createInventory();
  const root = scene.createRootEntity('Weapons');

  // --- in the hand -------------------------------------------------------------------------------
  const bones = detectHumanoidBoneMap(hero.model);
  const hands = {};
  for (const id of Object.keys(WEAPONS)) {
    const item = scene.createRootEntity(`Held_${id}`);
    BUILD[id](item, true);
    const h = HOLD[id];
    // The skeleton is authored at toy size and scaled up at its root: `worldUnits` keeps the weapon the
    // size it was built at and takes the grip offset in metres.
    const host = attachToHumanoidSocket(bones, 'hand_r', item, { position: h.at, rotationEuler: h.turn, worldUnits: true });
    if (!host) throw new Error('the character has no right hand to hold a weapon in');
    item.isActive = false;
    hands[id] = item;
  }
  let shown = true;
  // While a ranged weapon is aimed the arm holds it up along the line of sight: the pose eases there and back.
  let raised = null;
  let raise = 0;
  const aimPose = { dir: [0, 0, 1], straight: 0.9 };
  const armPose = { dir: [0, 0, 1], straight: 0.9 };

  // --- on the ground -----------------------------------------------------------------------------
  let stamp = 0;
  function makePickup(id, x, z, site) {
    const entity = root.createChild(site ? `Pickup_${id}` : 'Dropped');
    part(entity, 'Ring', looks().ringDisc, looks().ring, 0, 0.02, 0);
    const spinner = entity.createChild('Spinner');
    spinner.transform.setPosition(0, FLOAT_Y, 0);
    const models = {};
    for (const kind of site ? [id] : Object.keys(WEAPONS)) {
      const m = spinner.createChild(kind);
      // Lifted so it turns about its middle, and leaning as if stood in a rack.
      const tilt = m.createChild('Tilt');
      tilt.transform.setPosition(0, kind === 'sling' ? -0.08 : -0.26, 0);
      BUILD[kind](tilt, false);
      m.transform.setRotationEuler(0, 0, 0.32);
      m.isActive = kind === id;
      models[kind] = m;
    }
    const p = { id, x, y: 0, z, live: true, site, timer: 0, entity, spinner, models, spin: x * 1.7 + z, stamp: 0 };
    move(p, x, z);
    return p;
  }
  function move(p, x, z) {
    p.x = x;
    p.z = z;
    p.y = standHeight(x, z);
    p.entity.transform.setPosition(x, p.y, z);
  }
  function clearSpot(x, z) {
    if (!collision.blocked(x, z, 0.45)) return [x, z];
    for (let d = 0.6; d <= 3; d += 0.6) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        if (!collision.blocked(x + Math.sin(a) * d, z + Math.cos(a) * d, 0.45)) return [x + Math.sin(a) * d, z + Math.cos(a) * d];
      }
    }
    return [x, z];
  }
  const pickups = SITES.map(([id, x, z]) => makePickup(id, ...clearSpot(x, z), true));
  for (let i = 0; i < MAX_DROPPED; i++) {
    const p = makePickup('sword', 0, 0, false);
    p.live = false;
    p.entity.isActive = false;
    pickups.push(p);
  }

  /** Lay weapon `id` on the ground at (x, z): in a free "dropped" place, or in that of the oldest. */
  function putDown(id, x, z) {
    let slot = null;
    for (const p of pickups) {
      if (p.site) continue;
      if (!p.live) {
        slot = p;
        break;
      }
      if (!slot || p.stamp < slot.stamp) slot = p;
    }
    for (const kind of Object.keys(slot.models)) slot.models[kind].isActive = kind === id;
    slot.id = id;
    slot.live = true;
    slot.stamp = ++stamp;
    slot.entity.isActive = true;
    move(slot, x, z);
  }

  const api = {
    inventory,
    pickups,
    onChange: null,
    stats: { shots: 0, landed: 0 },
  };

  function changed() {
    const id = shown ? heldWeapon(inventory) : null;
    for (const kind of Object.keys(hands)) hands[kind].isActive = kind === id;
    poseArm();
    if (api.onChange) api.onChange(inventory);
  }

  /** The right arm's pose for what is held: carried, or `raise` (0..1) of the way up to the aim. */
  function poseArm() {
    const id = shown ? heldWeapon(inventory) : null;
    if (!id) {
      hero.carry = null;
      raise = 0;
      return;
    }
    const carry = HOLD[id].carry;
    if (raise <= 0) {
      hero.carry = carry;
      return;
    }
    const k = raise * raise * (3 - 2 * raise);
    for (let i = 0; i < 3; i++) armPose.dir[i] = carry.dir[i] + (aimPose.dir[i] - carry.dir[i]) * k;
    armPose.straight = carry.straight + (aimPose.straight - carry.straight) * k;
    hero.carry = armPose;
  }

  /** The hand a pellet leaves from, a little ahead of the body along `yaw`: written to `shot.position`. */
  function fromHand(yaw) {
    const hand = hero.joints.Hand_R.transform.getWorldPosition();
    shot.position[0] = player.x + Math.sin(yaw) * 0.45;
    shot.position[1] = Math.max(player.y + 0.9, Math.min(player.y + 1.45, hand[1]));
    shot.position[2] = player.z + Math.cos(yaw) * 0.45;
  }

  function loose() {
    fireProjectile3D(pool, shot);
    system.syncInstancedMesh();
    api.stats.shots++;
  }

  // --- pellets -----------------------------------------------------------------------------------
  const R = WEAPONS.sling.ranged;
  const system = root.createChild('Pellets').addComponent(ProjectileSystem3D).configure({
    capacity: MAX_PELLETS,
    gravity: R.gravity,
    geometry: looks().ball,
    material: looks().pellet,
    castShadow: false,
    receiveShadow: false,
  });
  // Stepped here, not by the engine: its own step has no place for a wall test that is not a scene raycast.
  system.enabled = false;
  const pool = system.pool;
  const shot = { position: [0, 0, 0], velocity: [0, 0, 0], scale: PELLET_SIZE, lifetime: R.life, color: 0xffffff, drag: 0.02 };
  const aimAt = [0, 0, 0];
  const lead = [0, 0, 0];
  const solveOptions = { gravity: R.gravity, arc: 'low', targetVelocity: lead };
  const solution = { velocity: [0, 0, 1], flightTime: 0, elevationRad: 0, interceptPoint: [0, 0, 0], inRange: true };
  const spheres = [];
  const inReach = [];
  const wallHit = { t: 0, point: [0, 0, 0], normal: [0, 1, 0] };
  let solidsNow = null;
  let onHitNow = null;

  function wallBetween(p0, p1) {
    // Two samples a step: at pellet speed that is one every 15 cm, thinner than any wall in town.
    for (let k = 1; k <= 2; k++) {
      const f = k / 2;
      const x = p0[0] + (p1[0] - p0[0]) * f;
      const y = p0[1] + (p1[1] - p0[1]) * f;
      const z = p0[2] + (p1[2] - p0[2]) * f;
      if (!solidAt(collision.colliders, x, y, z) && !(solidsNow && solidAt(solidsNow, x, y, z))) continue;
      const back = f - 0.25;
      wallHit.t = back;
      wallHit.point[0] = p0[0] + (p1[0] - p0[0]) * back;
      wallHit.point[1] = p0[1] + (p1[1] - p0[1]) * back;
      wallHit.point[2] = p0[2] + (p1[2] - p0[2]) * back;
      const dx = p1[0] - p0[0];
      const dz = p1[2] - p0[2];
      const d = Math.hypot(dx, dz) || 1;
      wallHit.normal[0] = -dx / d;
      wallHit.normal[1] = 0;
      wallHit.normal[2] = -dz / d;
      return wallHit;
    }
    return null;
  }
  const stepOptions = {
    gravity: R.gravity,
    groundSampler: standHeight,
    targets: inReach,
    segmentCollider: wallBetween,
    retireOnImpact: true,
    onImpact(ev) {
      if (ev.kind === 'sphere') api.stats.landed++;
      if (onHitNow) onHitNow(ev.kind === 'sphere' ? ev.targetId : -1, ev.point, ev.velocity);
    },
  };

  Object.assign(api, {
    pellets: system,
    /** The pickup E would take now, or null. */
    near() {
      const i = nearestPickup(pickups, player.x, player.z, inventory);
      return i >= 0 && Math.abs(pickups[i].y - player.y) < 1.2 ? pickups[i] : null;
    },
    /** Pick up what lies in reach. Returns its id, or null if nothing does. */
    take() {
      const p = api.near();
      if (!p) return null;
      const res = pickUp(inventory, p.id);
      if (!res.taken) return null;
      const { id, x, z } = p;
      p.live = false;
      p.entity.isActive = false;
      p.timer = RESTOCK;
      // Both hands full: the one that was held is left where the new one lay.
      if (res.dropped) putDown(res.dropped, x, z);
      changed();
      return id;
    },
    /** Keys 1, 2, 3 (`n` 0, 1, 2). Returns true if what is in hand changed. */
    select(n) {
      const ok = selectSlot(inventory, n);
      if (ok) changed();
      return ok;
    },
    /** The next thing carried (one button for all of it). */
    cycle() {
      const ok = cycleSlot(inventory);
      if (ok) changed();
      return ok;
    },
    /** Put down what is in hand, a step ahead. Returns its id, or null. */
    drop() {
      const id = dropHeld(inventory);
      if (!id) return null;
      let x = player.x + Math.sin(player.yaw) * 0.9;
      let z = player.z + Math.cos(player.yaw) * 0.9;
      if (collision.blocked(x, z, 0.3) || Math.abs(standHeight(x, z) - player.y) > 0.6) {
        x = player.x;
        z = player.z;
      }
      putDown(id, x, z);
      changed();
      return id;
    },
    /** The held weapon is out of sight in or on a vehicle. */
    show(visible) {
      if (visible === shown) return;
      shown = visible;
      changed();
    },
    /**
     * Loose a pellet along `yaw`. If one of `targets` ({ x, y, z, r, live, hitHeight, agent? }) is near
     * enough to dead ahead, the launch is solved to drop onto it (leading it if it walks); otherwise it
     * leaves at the slingshot's own elevation and falls where it falls.
     */
    fire(yaw, targets) {
      fromHand(yaw);
      lead[1] = 0;
      launchVelocity(yaw, R.elevation, R.speed, shot.velocity);
      const i = shotTarget(player.x, player.z, yaw, targets, R.range, R.cone);
      if (i >= 0) {
        const t = targets[i];
        aimAt[0] = t.x;
        aimAt[1] = t.y + (t.hitHeight ?? 0.5);
        aimAt[2] = t.z;
        lead[0] = t.agent ? t.agent.vx : 0;
        lead[2] = t.agent ? t.agent.vz : 0;
        const sol = solveBallisticLaunchVelocity3D(shot.position, aimAt, R.speed, solveOptions, solution);
        if (sol.inRange) {
          shot.velocity[0] = sol.velocity[0];
          shot.velocity[1] = sol.velocity[1];
          shot.velocity[2] = sol.velocity[2];
        }
      }
      loose();
      return i;
    },
    /**
     * Loose a pellet at `point` ([x, y, z]: what the crosshair is on), the launch solved from the hand so
     * its arc passes through it. Out of reach, it leaves along the crosshair's heading (`dir`, the unit
     * line of sight) at the elevation that carries farthest. Returns true if the point was in reach.
     */
    fireAt(point, dir) {
      fromHand(Math.atan2(point[0] - player.x, point[2] - player.z));
      lead[0] = 0;
      lead[1] = 0;
      lead[2] = 0;
      // The solver's arc is the closed form: no drag, no time step. The pellet has both and would pass a
      // little under the point (more, the farther it is), so the launch is solved again for a point raised
      // by what the last one missed by, until it passes through the point itself.
      aimAt[0] = point[0];
      aimAt[1] = point[1];
      aimAt[2] = point[2];
      let sol = solveBallisticLaunchVelocity3D(shot.position, aimAt, R.speed, solveOptions, solution);
      for (let k = 0; k < 4 && sol.inRange; k++) {
        const miss = passHeight(shot.position, sol.velocity, point, R.gravity, shot.drag);
        if (!(Math.abs(miss) > 0.02)) break; // near enough, or (NaN) it never gets there: leave it
        aimAt[1] -= miss;
        sol = solveBallisticLaunchVelocity3D(shot.position, aimAt, R.speed, solveOptions, solution);
      }
      if (sol.inRange) {
        shot.velocity[0] = sol.velocity[0];
        shot.velocity[1] = sol.velocity[1];
        shot.velocity[2] = sol.velocity[2];
      } else {
        const sight = Math.asin(Math.max(-1, Math.min(1, dir[1])));
        launchVelocity(Math.atan2(dir[0], dir[2]), lobElevation(sight, R.speed, R.gravity, point[1] - shot.position[1]), R.speed, shot.velocity);
      }
      loose();
      return sol.inRange;
    },
    /** Hold the weapon up along a line of sight of `pitch` (rad, up positive) while aiming; `null` lowers it. */
    aim(pitch) {
      raised = pitch;
    },
    /**
     * Once a frame. `targets` is everything a pellet can strike, `solids` the circles of whatever is
     * parked ({ kind, x, z, r, top }); `onHit(index, point, velocity)` is called for each pellet that
     * lands: `index` into `targets`, or -1 for a wall or the ground.
     */
    update(dt, targets, solids, onHit) {
      if (raised !== null || raise > 0) {
        if (raised !== null) aimCarry(raised, aimPose);
        raise = raised !== null ? Math.min(1, raise + dt * 7) : Math.max(0, raise - dt * 7);
        poseArm();
      }
      for (const p of pickups) {
        if (p.live) {
          p.spin += dt * 1.5;
          p.spinner.transform.setRotationEuler(0, p.spin, 0);
          p.spinner.transform.setPosition(0, FLOAT_Y + Math.sin(p.spin * 1.3) * 0.05, 0);
        } else if (p.site && p.timer > 0) {
          p.timer -= dt;
          if (p.timer <= 0) {
            p.live = true;
            p.entity.isActive = true;
          }
        }
      }
      if (pool.activeCount === 0) return;
      inReach.length = 0;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (!t.live || Math.abs(t.x - player.x) > 45 || Math.abs(t.z - player.z) > 45) continue;
        const s = spheres[i] || (spheres[i] = { id: i, center: [0, 0, 0], radius: 0 });
        s.center[0] = t.x;
        s.center[1] = t.y + (t.hitHeight ?? 0.5);
        s.center[2] = t.z;
        s.radius = t.r + 0.08;
        inReach.push(s);
      }
      solidsNow = solids;
      onHitNow = onHit;
      stepProjectiles3D(pool, dt, stepOptions);
      system.syncInstancedMesh();
    },
  });
  /** Id of the weapon in hand, or null for the fists. */
  Object.defineProperty(api, 'held', { get: () => heldWeapon(inventory) });
  return api;
}
