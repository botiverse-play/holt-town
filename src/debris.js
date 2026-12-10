// Parts knocked off a vehicle. Each piece is an entity driven by the engine's debris shard controller
// (ballistic flight, floor bounce, tumble, settling). Around it this file adds what that controller does
// not know about: the terrain under the piece, the walls around the crash, lying flat once it has come
// to rest, and a budget - a fixed number of pieces, each removed after a while, the oldest reused first.
import { DebrisShardScript, MeshRenderer } from '@holtjs/stage/entity';
import { pushOut } from './logic/collision.js';
import { boxHalfHeight, layFlat } from './logic/tumble.js';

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

/** The controller's floor test keeps the centre `radius * FLOOR_FACTOR` above the floor. */
const FLOOR_FACTOR = 0.48;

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
    // Stepped from `update` below, not by the engine: the floor has to be set for each piece first.
    shard.enabled = false;
    entity.isActive = false;
    pieces.push({ entity, renderer, shard, half: [0.1, 0.1, 0.1], reach: 0.1, age: 0, live: false, flat: false, serial: 0 });
  }
  let walls = [];
  let serial = 0;
  let live = 0;
  const quat = [0, 0, 0, 1];

  function retire(piece) {
    if (!piece.live) return;
    piece.live = false;
    piece.entity.isActive = false;
    live--;
  }

  /** Remember the town colliders around (x, z): pieces bounce off these. */
  function buildWalls(x, z) {
    if (!collision) return;
    walls = collision.query(x, z, DEBRIS.wallReach);
    if (walls.length > DEBRIS.maxWalls) {
      walls.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
      walls.length = DEBRIS.maxWalls;
    }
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
    piece.reach = Math.min(0.5, Math.max(half[0], half[1], half[2]));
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
      const p = t.position;
      const floor = groundAt(p[0], p[2]);
      if (!s.settled) {
        // The floor is the terrain under the piece, and the piece is as tall as it stands right now.
        s.floorY = floor;
        s.radius = boxHalfHeight(t.rotationQuaternion, piece.half) / FLOOR_FACTOR;
        s.stepShard(dt);
        const now = t.position;
        let x = now[0];
        let z = now[2];
        for (let i = 0; i < walls.length; i++) {
          const w = walls[i];
          if (w.top != null && now[1] - floor > w.top) continue;
          const out = pushOut(x, z, piece.reach, w);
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
      } else {
        // Stopped bouncing: topple onto the flat side and sit on the ground.
        const leftAngle = layFlat(t.rotationQuaternion, piece.half, Math.min(1, DEBRIS.toppleRate * dt), quat);
        t.setRotationQuaternion(quat[0], quat[1], quat[2], quat[3]);
        t.setPosition(p[0], floor + boxHalfHeight(quat, piece.half), p[2]);
        if (leftAngle < 0.01) piece.flat = true;
      }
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
