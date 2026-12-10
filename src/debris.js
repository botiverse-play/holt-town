// Parts knocked off a vehicle. Each piece is an entity driven by the engine's debris shard controller:
// ballistic flight over the terrain, the bounce off walls, the tumble as a box, falling flat when it has
// stopped. This file adds a budget - a fixed number of pieces, each removed after a while, the oldest
// reused first - and the walls the controller has no shape for (round ones and boxes at an angle).
import { DebrisShardScript, MeshRenderer, evaluateBoxRestHeight3D, layBoxFlat3D } from '@holtjs/stage/entity';
import { pushOut } from './logic/collision.js';

export const DEBRIS = {
  /** Pieces that can exist at once. */
  capacity: 28,
  /** Seconds a piece exists, and how long it takes to shrink away at the end. */
  lifeSec: 14,
  fadeSec: 0.6,
  /** How fast a piece that has stopped bouncing topples onto its flat side (1/s). */
  toppleRate: 9,
  /** Town colliders remembered as walls: the ones nearest the latest crash. */
  maxWalls: 12,
  wallReach: 10,
  wallBounce: 0.35,
};

/**
 * A town collider as a box the controller bounces pieces off, or null when it is not one: the controller
 * knows boxes along the world axes only.
 */
export function wallBox(c) {
  if (c.kind !== 'box') return null;
  const sin = Math.abs(Math.sin(c.yaw || 0));
  if (sin > 1e-6 && sin < 1 - 1e-6) return null;
  const hx = sin < 0.5 ? c.hx : c.hz; // a quarter turn swaps the sides
  const hz = sin < 0.5 ? c.hz : c.hx;
  return { min: [c.x - hx, -Infinity, c.z - hz], max: [c.x + hx, c.top ?? Infinity, c.z + hz] };
}

/** Sort town colliders into the controller's boxes and the ones it has no shape for (both arrays are refilled). */
export function sortWalls(colliders, boxes, others) {
  boxes.length = 0;
  others.length = 0;
  for (const c of colliders) {
    const box = wallBox(c);
    if (box) boxes.push(box);
    else others.push(c);
  }
}

const FLAT = [0, 0, 0, 1];
/**
 * For `onSettle`. On the ground the controller has laid a box piece flat. On top of an obstacle the piece
 * stops as the ball it met the obstacle as, `radius` up and at the tilt it had: lay it down on what it
 * stands on.
 */
export function layOnObstacle(shard) {
  const t = shard.transform;
  const p = t.position;
  if (p[1] <= shard.groundHeightAt(p[0], p[2]) + shard.restHeight + 1e-3) return;
  const top = p[1] - shard.radius;
  layBoxFlat3D(t.rotationQuaternion, shard.halfExtents, 1, FLAT);
  t.setRotationQuaternion(FLAT[0], FLAT[1], FLAT[2], FLAT[3]);
  t.setPosition(p[0], top + evaluateBoxRestHeight3D(FLAT, shard.halfExtents), p[2]);
}

/**
 *   groundAt(x, z)  height of the ground
 *   collision       the town's collision world (src/logic/collision.js): its colliders are the walls
 */
export function createDebris(scene, { groundAt, collision }) {
  const pieces = [];
  for (let i = 0; i < DEBRIS.capacity; i++) {
    const entity = scene.createRootEntity(`Debris:${i}`);
    const renderer = entity.addComponent(MeshRenderer);
    const shard = entity.addComponent(DebrisShardScript);
    // Stepped from `update` below, not by the engine: the pool decides what moves, with the game's time.
    shard.enabled = false;
    shard.groundSampler = groundAt;
    shard.toppleRate = DEBRIS.toppleRate;
    shard.obstacleRestitution = DEBRIS.wallBounce;
    entity.isActive = false;
    const piece = { entity, renderer, shard, half: [0.1, 0.1, 0.1], age: 0, live: false, flat: false, serial: 0 };
    shard.halfExtents = piece.half;
    shard.onSettle = () => {
      piece.flat = true;
      layOnObstacle(shard);
    };
    pieces.push(piece);
  }
  /** Walls as the controller's boxes (one array, read by every piece), and the ones it has no shape for. */
  const boxes = [];
  const others = [];
  let serial = 0;
  let live = 0;

  function retire(piece) {
    if (!piece.live) return;
    piece.live = false;
    piece.entity.isActive = false;
    live--;
  }

  /** Remember the town colliders around (x, z): pieces bounce off these. */
  function buildWalls(x, z) {
    if (!collision) return;
    const walls = collision.query(x, z, DEBRIS.wallReach);
    if (walls.length > DEBRIS.maxWalls) {
      walls.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      walls.length = DEBRIS.maxWalls;
    }
    sortWalls(walls, boxes, others);
  }

  /**
   * Throw one piece.
   *   geometry, material  what it looks like (shared with the part it came from)
   *   position, rotation  world pose [x, y, z], [x, y, z, w]
   *   half                half extents of its box [x, y, z] (m)
   *   velocity, spin      m/s, rad/s
   */
  function spawn(geometry, material, position, rotation, half, velocity, spin) {
    let piece = null;
    for (const p of pieces) {
      if (!p.live) {
        piece = p;
        break;
      }
      if (!piece || p.serial < piece.serial) piece = p; // all in use: the oldest goes
    }
    retire(piece);
    piece.renderer.geometry = geometry;
    piece.renderer.material = material;
    const t = piece.entity.transform;
    t.setPosition(position[0], position[1], position[2]);
    t.setRotationQuaternion(rotation[0], rotation[1], rotation[2], rotation[3]);
    t.setScale(1, 1, 1);
    piece.entity.isActive = true;
    const s = piece.shard;
    s.linearVelocity[0] = velocity[0];
    s.linearVelocity[1] = velocity[1];
    s.linearVelocity[2] = velocity[2];
    s.angularVelocity[0] = spin[0];
    s.angularVelocity[1] = spin[1];
    s.angularVelocity[2] = spin[2];
    s.settled = false;
    s.restitution = 0.38;
    s.floorFriction = 0.7;
    s.linearDamping = 0.15;
    s.angularDamping = 0.5;
    piece.half[0] = half[0];
    piece.half[1] = half[1];
    piece.half[2] = half[2];
    s.radius = Math.min(0.5, Math.max(half[0], half[1], half[2])); // its reach against walls
    s.obstacles = boxes;
    piece.age = 0;
    piece.flat = false;
    piece.live = true;
    piece.serial = ++serial;
    live++;
    return piece;
  }

  function update(dt) {
    if (live === 0) return;
    for (const piece of pieces) {
      if (!piece.live) continue;
      piece.age += dt;
      const left = DEBRIS.lifeSec - piece.age;
      if (left <= 0) {
        retire(piece);
        continue;
      }
      const t = piece.entity.transform;
      if (left < DEBRIS.fadeSec) {
        const k = left / DEBRIS.fadeSec;
        t.setScale(k, k, k);
      }
      if (piece.flat) continue; // lying still: nothing to do until it is taken away
      const s = piece.shard;
      s.stepShard(dt);
      if (piece.flat) continue;
      // Round walls and boxes at an angle: pushed out of them and turned back here.
      const now = t.position;
      let x = now[0];
      let z = now[2];
      for (let i = 0; i < others.length; i++) {
        const w = others[i];
        if (w.top != null && now[1] > w.top) continue;
        const out = pushOut(x, z, s.radius, w);
        if (!out[2]) continue;
        const nx = out[0] - x;
        const nz = out[1] - z;
        const d = Math.hypot(nx, nz);
        x = out[0];
        z = out[1];
        if (d > 1e-6) {
          const vn = (s.linearVelocity[0] * nx + s.linearVelocity[2] * nz) / d;
          if (vn < 0) {
            s.linearVelocity[0] -= ((1 + DEBRIS.wallBounce) * vn * nx) / d;
            s.linearVelocity[2] -= ((1 + DEBRIS.wallBounce) * vn * nz) / d;
          }
        }
      }
      if (x !== now[0] || z !== now[2]) t.setPosition(x, now[1], z);
    }
  }

  return {
    spawn,
    update,
    buildWalls,
    pieces,
    /** { live: pieces that exist, moving: pieces not yet lying flat } */
    counts() {
      let moving = 0;
      for (const p of pieces) if (p.live && !p.flat) moving++;
      return { live, moving };
    },
    clear() {
      for (const piece of pieces) retire(piece);
    },
  };
}
