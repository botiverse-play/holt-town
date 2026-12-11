// Parts knocked off a vehicle. Each piece is an entity driven by the engine's debris shard controller:
// ballistic flight over the terrain, the bounce off walls, the tumble as a box, falling flat when it has
// stopped. This file adds a budget - a fixed number of pieces, each removed after a while, the oldest
// reused first - and hands the controller the town's colliders near a crash as its obstacles.
import { DebrisShardScript, MeshRenderer } from '@holtjs/stage/entity';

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

/** Where a round obstacle's base is put: below any ground, so that it stands as deep as a box does. */
const DEEP = -1000;

/**
 * A town collider (src/logic/collision.js) as the controller's obstacle: a box turned by the collider's own
 * `yaw`, or an upright cylinder. Without a `top` it is as high as anything flies; one with a landing
 * `deck` (the helipad) is as high as that, as it is for feet and pellets: pieces come to rest on the deck.
 */
export function obstacleOf(c) {
  const top = c.deck ?? c.top ?? Infinity;
  if (c.kind === 'circle') return { center: [c.x, DEEP, c.z], radius: c.r, height: top - DEEP };
  return { min: [c.x - c.hx, -Infinity, c.z - c.hz], max: [c.x + c.hx, top, c.z + c.hz], yaw: c.yaw || 0 };
}

/** Refill `out` with the obstacles of `colliders`. */
export function obstaclesOf(colliders, out) {
  out.length = 0;
  for (const c of colliders) out.push(obstacleOf(c));
  return out;
}

/**
 *   groundAt(x, z)  height of the ground
 *   collision       the town's collision world (src/logic/collision.js): its colliders are the walls
 */
export function createDebris(scene, { groundAt, collision }) {
  const pieces = [];
  /** The walls as the controller's obstacles: one array, read by every piece. */
  const walls = [];
  for (let i = 0; i < DEBRIS.capacity; i++) {
    const entity = scene.createRootEntity(`Debris:${i}`);
    const renderer = entity.addComponent(MeshRenderer);
    const shard = entity.addComponent(DebrisShardScript);
    // Stepped from `update` below, not by the engine: the pool decides what moves, with the game's time.
    shard.enabled = false;
    shard.groundSampler = groundAt;
    shard.toppleRate = DEBRIS.toppleRate;
    shard.obstacleRestitution = DEBRIS.wallBounce;
    shard.obstacles = walls;
    entity.isActive = false;
    const piece = { entity, renderer, shard, half: [0.1, 0.1, 0.1], age: 0, live: false, flat: false, serial: 0 };
    shard.halfExtents = piece.half;
    shard.onSettle = () => {
      piece.flat = true;
    };
    pieces.push(piece);
  }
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
    const near = collision.query(x, z, DEBRIS.wallReach);
    if (near.length > DEBRIS.maxWalls) {
      near.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      near.length = DEBRIS.maxWalls;
    }
    obstaclesOf(near, walls);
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
      piece.shard.stepShard(dt);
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
