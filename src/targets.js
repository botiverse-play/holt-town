// Things to hit, built from engine primitives: training dummies and hanging targets in the dojo,
// crates and traffic cones on the streets. How each one answers a blow is an engine part:
//   - HitReaction3D rocks the dummies, swings the targets and jolts the crates (a damped angular spring
//     kicked by the blow's direction and where it landed);
//   - a crate is a loose body like the props of src/props.js (src/bodies.js): it is pushed along by
//     whoever walks into it, knocked about by cars, shoved by a blow, and stacks;
//   - DestructibleMesh3D breaks a crate into Voronoi shards (cut once at start-up, thrown when it breaks);
//   - DebrisShardScript is the body of a struck cone: a box that flies, tumbles, bounces on the terrain
//     and off the town's walls, and falls onto its side when it stops.
// What is left to this file is where they stand and putting things back.
import {
  DebrisShardScript,
  DestructibleMesh3D,
  HitReaction3D,
  MeshRenderer,
  PhysicalMaterial3D,
  createBoxGeometry,
  createConeGeometry,
  createCylinderGeometry,
  createSphereGeometry,
} from '@holtjs/stage/entity';
import { obstaclesOf } from './debris.js';
import { PROPS, damageCrate, tossVelocity } from './logic/combat.js';
import { TIDY } from './logic/impact.js';
import { looseKick } from './logic/weapons.js';
import { WORLD, standHeight } from './logic/layout.js';

const DEG = Math.PI / 180;

/** Where things stand: [x, z, yaw in degrees]. A spot that turns out to be taken is moved to the nearest free one. */
export const SITES = {
  // The dojo yard, north and south of the practice ground beside the tatami platform.
  dummy: [[-29, 36, 0], [-26.4, 36, 0], [-23.8, 36, 0]],
  board: [[-28.5, 45.6, 180], [-26, 45.6, 180], [-23.5, 45.6, 180]],
  crate: [
    [-9.4, 19.2, 12], [-10.5, 19.9, -20], // by the spawn
    [-20, -17.6, 8], [-21.1, -18.5, 30], [-31, -33, 0], // market square
    [20.5, -15.5, -10], [33, -33.5, 25], // urban block
    [-6.5, 58, 5], [7.5, 58.2, -15], // quay
  ],
  cone: [
    [-4.9, 12.6, 0], [-4.9, 14.4, 0], [-4.9, 16.2, 0], [-4.9, 18, 0], // the pavement by the spawn
    [-14, -13.5, 0], [-15.4, -13.5, 0], // market corner
    [17.5, -12.2, 0], [19, -12.2, 0], [20.5, -12.2, 0], // urban block
    [4.9, 40, 0], [4.9, 42, 0], // the avenue down to the harbour
  ],
};

const FLASH_TIME = 0.13;
const FLASH_COLOR = 0xfff0cf;
const POP_TIME = 0.22;
/** Broken crates lying about at once, and how long their shards stay (s). */
const MAX_DEBRIS = 3;
const DEBRIS_LIFE = 3.2;
const DEBRIS_FADE = 0.45;
const CONE_GRAVITY = -17;
/** Height of a cone's middle above its base: the point its body turns about (m). */
const CONE_MID = 0.31;
/** The cone as a box about that point, and its reach against walls (m). */
const CONE_HALF = [0.18, CONE_MID, 0.18];
const CONE_REACH = 0.16;
/** Town colliders within this of a struck cone are its walls: farther than a blow sends it (m). */
const CONE_WALLS = 14;
/** The west, east and north edges of the town as walls for a cone (the south edge is the quay: it falls in). */
const EDGE = 50;
const FAR = WORLD.half + EDGE;
const TOWN_EDGE = [
  { min: [-FAR, -Infinity, -FAR], max: [-WORLD.half, Infinity, FAR] },
  { min: [WORLD.half, -Infinity, -FAR], max: [FAR, Infinity, FAR] },
  { min: [-FAR, -Infinity, -FAR], max: [FAR, Infinity, -WORLD.half] },
];
/** Past the quay edge the ground is the harbour bed. */
const coneGround = (x, z) => (z > WORLD.quayZ + 0.2 ? WORLD.waterY - 1.2 : standHeight(x, z));

let shared = null;
function geometry() {
  if (!shared) {
    const size = PROPS.crate.size;
    shared = {
      base: createCylinderGeometry(0.28, 0.34, 0.1, 18),
      post: createCylinderGeometry(0.07, 0.08, 0.75, 12),
      torso: createBoxGeometry(0.46, 0.52, 0.3, 0.1),
      arms: createCylinderGeometry(0.05, 0.05, 0.86, 10),
      mark: createCylinderGeometry(0.11, 0.11, 0.02, 16),
      head: createSphereGeometry(0.17, 18, 12),
      band: createCylinderGeometry(0.176, 0.176, 0.05, 18),
      pole: createCylinderGeometry(0.035, 0.04, 1.72, 8),
      foot: createBoxGeometry(0.12, 0.06, 0.56, 0.02),
      bar: createCylinderGeometry(0.035, 0.035, 1.06, 8),
      rope: createCylinderGeometry(0.012, 0.012, 0.24, 6),
      disc: createCylinderGeometry(0.4, 0.4, 0.07, 28),
      ring1: createCylinderGeometry(0.29, 0.29, 0.078, 24),
      ring2: createCylinderGeometry(0.18, 0.18, 0.086, 20),
      bull: createCylinderGeometry(0.075, 0.075, 0.094, 14),
      // A plain box: it is the one mesh here that gets cut into shards.
      crate: createBoxGeometry(size, size, size),
      lid: createBoxGeometry(size + 0.05, 0.07, size + 0.05, 0.015),
      coneBase: createBoxGeometry(0.36, 0.04, 0.36, 0.012),
      coneBody: createConeGeometry(0.15, 0.58, 18),
      coneBand: createCylinderGeometry(0.076, 0.105, 0.11, 18),
    };
  }
  return shared;
}

const material = (color, roughness = 0.7) =>
  new PhysicalMaterial3D({ color, roughness, metalness: 0.02, emissive: 0x000000, emissiveIntensity: 0 });

/** Small trim casts no shadow: it would add a shadow draw each for nothing anyone could see. */
const NO_SHADOW = new Set(['Mark', 'Band', 'Rope', 'Foot', 'White', 'Inner', 'Bull', 'Lid', 'Skid']);

function part(parent, name, geo, mat, x = 0, y = 0, z = 0) {
  const e = parent.createChild(name);
  e.transform.setPosition(x, y, z);
  const mr = e.addComponent(MeshRenderer);
  mr.geometry = geo;
  mr.material = mat;
  mr.castShadow = !NO_SHADOW.has(name);
  mr.receiveShadow = true;
  return e;
}

/** Nearest spot to (x, z) where a circle of radius `r` stands clear of the town's colliders. */
function clearSpot(collision, x, z, r) {
  if (!collision.blocked(x, z, r)) return [x, z];
  for (let d = 0.6; d <= 4.2; d += 0.6) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = x + Math.sin(a) * d;
      const pz = z + Math.cos(a) * d;
      if (!collision.blocked(px, pz, r)) return [px, pz];
    }
  }
  return [x, z];
}

function buildDummy(scene, t) {
  const g = geometry();
  const wood = material(0x8a5a33, 0.75);
  const canvas = material(0xd9c39a, 0.9);
  const red = material(0xc23b2a, 0.6);
  const root = scene.createRootEntity('TrainingDummy');
  part(root, 'Base', g.base, wood, 0, 0.05, 0);
  const spine = root.createChild('Spine');
  spine.transform.setPosition(0, 0.1, 0);
  part(spine, 'Post', g.post, wood, 0, 0.375, 0);
  part(spine, 'Torso', g.torso, canvas, 0, 0.8, 0);
  part(spine, 'Arms', g.arms, wood, 0, 0.93, 0).transform.setRotationEuler(0, 0, Math.PI / 2);
  part(spine, 'Mark', g.mark, red, 0, 0.8, 0.152).transform.setRotationEuler(Math.PI / 2, 0, 0);
  const head = spine.createChild('Head');
  head.transform.setPosition(0, 1.08, 0);
  part(head, 'Skull', g.head, canvas, 0, 0.15, 0);
  part(head, 'Band', g.band, red, 0, 0.18, 0);
  t.reaction = root.addComponent(HitReaction3D).configure({
    stiffness: 70,
    damping: 4.5,
    maxAngleRad: 0.55,
    childPropagation: 0.7,
    bones: [{ entity: spine, weight: 1 }, { entity: head, weight: 1.5, stiffness: 115, damping: 5 }],
  });
  t.kick = 1.8;
  t.hitHeight = 0.95;
  t.mats = [wood, canvas, red];
  return root;
}

function buildBoard(scene, t) {
  const g = geometry();
  const wood = material(0x7a5232, 0.75);
  const straw = material(0xe8dcc0, 0.9);
  const red = material(0xc8392b, 0.6);
  const gold = material(0xf2c23c, 0.5);
  const root = scene.createRootEntity('HangingTarget');
  for (const sx of [-1, 1]) {
    part(root, 'Pole', g.pole, wood, sx * 0.5, 0.86, 0);
    part(root, 'Foot', g.foot, wood, sx * 0.5, 0.03, 0);
  }
  part(root, 'Bar', g.bar, wood, 0, 1.7, 0).transform.setRotationEuler(0, 0, Math.PI / 2);
  const hinge = root.createChild('Hinge');
  hinge.transform.setPosition(0, 1.7, 0);
  for (const sx of [-1, 1]) part(hinge, 'Rope', g.rope, wood, sx * 0.2, -0.13, 0);
  const face = hinge.createChild('Face');
  face.transform.setPosition(0, -0.62, 0);
  face.transform.setRotationEuler(Math.PI / 2, 0, 0);
  part(face, 'Disc', g.disc, red);
  part(face, 'White', g.ring1, straw);
  part(face, 'Inner', g.ring2, red);
  part(face, 'Bull', g.bull, gold);
  // It hangs: the lever points down from the hinge, so a blow swings the face away from the striker.
  t.reaction = root.addComponent(HitReaction3D).configure({
    stiffness: 30,
    damping: 1.7,
    maxAngleRad: 1.15,
    bones: [{ entity: hinge, weight: 1, upAxis: [0, -1, 0] }],
  });
  t.kick = 2.3;
  t.hitHeight = 1.08;
  t.mats = [straw, red, gold];
  return root;
}

function buildCrate(scene, t, seed) {
  const g = geometry();
  const size = PROPS.crate.size;
  const wood = material(0xb98a52, 0.82);
  const trimMat = material(0x7d5630, 0.8);
  // The origin is the middle of the box, where its body's is; it rocks about the middle of its base.
  const root = scene.createRootEntity('Crate');
  const rock = root.createChild('Rock');
  rock.transform.setPosition(0, -size / 2, 0);
  const box = part(rock, 'Box', g.crate, wood, 0, size / 2, 0);
  const trim = rock.createChild('Trim');
  part(trim, 'Lid', g.lid, trimMat, 0, size - 0.02, 0);
  part(trim, 'Skid', g.lid, trimMat, 0, 0.02, 0);
  t.reaction = root.addComponent(HitReaction3D).configure({
    stiffness: 150,
    damping: 9,
    maxAngleRad: 0.2,
    bones: [{ entity: rock, weight: 1 }],
  });
  t.breakable = box.addComponent(DestructibleMesh3D).configure({
    fragmentCount: 9,
    seed: 7001 + seed * 131,
    cutMaterial: material(0xdcb57c, 0.9),
    radialImpulse: 2.6,
    upwardImpulse: 2.8,
    angularSpeed: 7,
    gravity: -15,
    restitution: 0.3,
  });
  // Cut now, so breaking later costs no more than spawning the shards.
  t.breakable.prefracture();
  t.box = box.getComponent(MeshRenderer);
  t.trim = trim;
  t.kick = 1.1;
  t.hitHeight = size * 0.6;
  t.mats = [wood, trimMat];
  t.strength = PROPS.crate.hits;
  t.away = 0;
  return root;
}

function buildCone(scene, t) {
  const g = geometry();
  const orange = material(0xf26a1b, 0.55);
  const white = material(0xf4f1ea, 0.5);
  const root = scene.createRootEntity('TrafficCone');
  part(root, 'Base', g.coneBase, orange, 0, 0.02 - CONE_MID, 0);
  part(root, 'Body', g.coneBody, orange, 0, 0.33 - CONE_MID, 0);
  part(root, 'Band', g.coneBand, white, 0, 0.345 - CONE_MID, 0);
  const body = root.addComponent(DebrisShardScript);
  body.gravity = CONE_GRAVITY;
  body.restitution = 0.34;
  body.floorFriction = 0.6;
  body.angularDamping = 0.6;
  body.halfExtents = [...CONE_HALF];
  body.radius = CONE_REACH;
  body.groundSampler = coneGround;
  body.onSettle = () => {
    const p = root.transform.position;
    t.y = p[1] - body.restHeight;
    // Sunk in the harbour: put back soon.
    if (p[2] > WORLD.quayZ + 0.2) t.idle = PROPS.cone.respawn - 3;
  };
  body.settled = true;
  t.body = body;
  t.hitHeight = 0.3;
  t.mats = [orange, white];
  t.idle = 0;
  t.displaced = false;
  return root;
}

const BUILDERS = { dummy: buildDummy, board: buildBoard, crate: buildCrate, cone: buildCone };
/** What stands fixed in the ground and is walked round: [radius, height]. (A crate is a loose body instead.) */
const BLOCKS = { dummy: [0.3, 1.5], board: [0.42, 1.75] };

/**
 * Build everything in SITES. `collision` is the town's static collision world; `loose` is where loose
 * bodies live ({ addLoose, bodies }: src/knocks.js). Without it there are no crates.
 * Returns { list, blockers, hit, update }: `list` holds every target as { kind, x, y, z, r, live, ... },
 * `blockers` the circles a walker cannot pass (kept up to date in place).
 */
export function createTargets(scene, collision, loose = null) {
  const list = [];
  const blockers = [];
  const debris = [];
  const toss = [0, 0, 0];
  const half = PROPS.crate.size / 2;

  for (const kind of Object.keys(SITES)) {
    if (kind === 'crate' && !loose) continue;
    SITES[kind].forEach(([sx, sz, yaw], i) => {
      const r = PROPS[kind].r;
      const [x, z] = clearSpot(collision, sx, sz, r + 0.25);
      const y = standHeight(x, z);
      const t = { kind, x, y, z, r, live: true, home: { x, y, z, yaw: yaw * DEG }, flash: 0, lit: false, pop: 0, blocker: null };
      t.root = BUILDERS[kind](scene, t, i);
      if (kind === 'crate') {
        t.thing = loose.addLoose({ half: [half, half, half], mass: PROPS.crate.mass, x, y: y + half, z, yaw: t.home.yaw });
        followBody(t);
      } else {
        place(t, x, y, z);
        t.root.transform.setRotationEuler(0, t.home.yaw, 0);
      }
      if (BLOCKS[kind]) {
        t.blocker = { kind: 'circle', x, z, r: BLOCKS[kind][0], top: y + BLOCKS[kind][1] };
        blockers.push(t.blocker);
      }
      list.push(t);
    });
  }

  function place(t, x, y, z) {
    t.x = x;
    t.y = y;
    t.z = z;
    t.root.transform.setPosition(x, t.kind === 'cone' ? y + CONE_MID : y, z);
    if (t.blocker) {
      t.blocker.x = x;
      t.blocker.z = z;
    }
  }

  /** A crate is where its body is, the way it lies. */
  function followBody(t) {
    const { body, collider } = t.thing;
    const p = body.position;
    const q = body.rotation;
    t.x = p[0];
    t.y = collider.bottom;
    t.z = p[2];
    t.root.transform.setPosition(p[0], p[1], p[2]);
    t.root.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
    t.shown = !body.awake;
  }

  function removeDebris(i) {
    debris[i].set.container.destroy();
    debris.splice(i, 1);
  }

  function breakCrate(t, dx, dz, power) {
    if (debris.length >= MAX_DEBRIS) removeDebris(0);
    const set = t.breakable.shatter({ floorY: t.y });
    if (set) {
      // The engine throws the shards outward from the middle; add the way the blow was going.
      const push = 1.4 + 0.9 * Math.min(3, power);
      for (const shard of set.shardScripts) {
        shard.linearVelocity[0] += dx * push;
        shard.linearVelocity[2] += dz * push;
      }
      debris.push({ set, age: 0 });
    }
    t.live = false;
    t.trim.isActive = false;
    t.timer = PROPS.crate.respawn;
    // Out of the world: a broken crate blocks nothing and nothing rests on it.
    t.thing.solid = false;
    loose.bodies.setSolid(t.thing.body, false);
  }

  function restore(t) {
    if (t.kind === 'crate') {
      t.thing.solid = true;
      loose.bodies.setSolid(t.thing.body, true);
      loose.bodies.place(t.thing.body, t.home.x, t.home.y + half, t.home.z, t.home.yaw);
      t.thing.outlined = false;
      t.away = 0;
      followBody(t);
    } else {
      place(t, t.home.x, t.home.y, t.home.z);
      t.root.transform.setRotationEuler(0, t.home.yaw, 0);
    }
    t.live = true;
    t.pop = POP_TIME;
    if (t.kind === 'crate') {
      t.strength = PROPS.crate.hits;
      t.box.enabled = true;
      t.trim.isActive = true;
      t.reaction.resetReactions();
    } else {
      t.body.settled = true;
      t.idle = 0;
      t.displaced = false;
    }
  }

  /**
   * Land a blow of `power` going along (dx, dz) on target `t`, at world point `point` ([x, y, z]).
   * Returns what happened: 'rock' | 'slide' (a crate shoved along) | 'break' | 'toss'.
   */
  function hit(t, dx, dz, power, point) {
    t.flash = FLASH_TIME;
    if (t.kind === 'cone') {
      const b = t.body;
      tossVelocity(dx, dz, power, toss);
      b.linearVelocity[0] = toss[0];
      b.linearVelocity[1] = toss[1];
      b.linearVelocity[2] = toss[2];
      // Tumble about the axis across the blow, with a little spin of its own.
      const spin = 5 + 2.5 * power;
      b.angularVelocity[0] = dz * spin;
      b.angularVelocity[1] = (power % 1) * 4 - 2;
      b.angularVelocity[2] = -dx * spin;
      b.settled = false;
      // What the engine bounces it off: the town's colliders around it and the town's edge.
      obstaclesOf(collision.query(t.x, t.z, CONE_WALLS), (b.obstacles ??= [])).push(...TOWN_EDGE);
      t.idle = 0;
      t.displaced = true;
      return 'toss';
    }
    if (t.kind === 'crate' && damageCrate(t, power)) {
      breakCrate(t, dx, dz, power);
      return 'break';
    }
    t.reaction.applyHit({ direction: [dx, 0, dz], hitPoint: point, strength: t.kick * power });
    if (t.kind !== 'crate') return 'rock';
    // The body is the physics world's: the blow adds to its velocity, as with any loose prop.
    looseKick(PROPS.crate.mass, power, dx, dz, toss);
    loose.bodies.kick(t.thing.body, toss[0], toss[1], toss[2]);
    return 'slide';
  }

  function stepCrate(t, dt, player) {
    if (!t.live) {
      t.timer -= dt;
      // Not back on top of someone standing where it was.
      if (t.timer <= 0 && Math.hypot(player.x - t.home.x, player.z - t.home.z) > 1.4) restore(t);
      return;
    }
    const { thing } = t;
    // An awake body is drawn every frame; one that has fallen asleep once more, where it lies.
    if (thing.body.awake || !t.shown) followBody(t);
    // Pushed or knocked away from its place, at rest, and nobody near for a while: someone has put it back.
    const off = Math.abs(t.x - t.home.x) + Math.abs(t.z - t.home.z);
    if (!thing.body.awake && off > TIDY.moved && Math.hypot(player.x - t.x, player.z - t.z) > TIDY.radius) {
      t.away += dt;
      if (t.away >= TIDY.afterSec) restore(t);
    } else {
      t.away = 0;
    }
  }

  function stepCone(t, dt) {
    const b = t.body;
    if (b.settled) {
      if (!t.displaced) return;
      t.idle += dt;
      if (t.idle > PROPS.cone.respawn) restore(t);
      return;
    }
    // The engine has moved it over the ground and off the walls: note where it is.
    const p = t.root.transform.position;
    t.x = p[0];
    t.z = p[2];
    t.y = p[1] - b.restHeight; // its lowest point, however it lies
  }

  function stepLook(t, dt) {
    if (t.flash > 0 || t.lit) {
      t.flash = Math.max(0, t.flash - dt);
      t.lit = t.flash > 0;
      const k = t.lit ? 0.1 + 0.36 * (t.flash / FLASH_TIME) : 0;
      for (const m of t.mats) {
        m.emissive = t.lit ? FLASH_COLOR : 0x000000;
        m.emissiveIntensity = k;
      }
    }
    if (t.pop > 0) {
      t.pop = Math.max(0, t.pop - dt);
      const u = 1 - t.pop / POP_TIME;
      const s = u * u * (3 - 2 * u);
      t.root.transform.setScale(s, s, s);
    }
  }

  /** Once a frame, after the engine has stepped. `player` is the body on foot ({ x, z }). */
  function update(dt, player) {
    for (const t of list) {
      if (t.kind === 'crate') stepCrate(t, dt, player);
      else if (t.kind === 'cone') stepCone(t, dt);
      stepLook(t, dt);
    }
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.age += dt;
      if (d.age >= DEBRIS_LIFE + DEBRIS_FADE) {
        removeDebris(i);
      } else if (d.age > DEBRIS_LIFE) {
        const s = 1 - (d.age - DEBRIS_LIFE) / DEBRIS_FADE;
        for (const e of d.set.shardEntities) e.transform.setScale(s, s, s);
      }
    }
  }

  return { list, blockers, debris, hit, update, restore };
}
