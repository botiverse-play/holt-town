// Everyone on foot is one kind of body (src/logic/foot.js): the hero and the townsfolk are stepped by
// the same function against the same colliders, push the same loose things, and are knocked down by
// the same blows. What differs is where the wish to move comes from: the player's stick, or a
// pedestrian's own head (the engine's crowd simulation, which is asked only where it wants to go).
// Here: turning that wish into the body's input, and two bodies that have walked into each other.
// Pure: no engine imports.
import { FOOT } from './foot.js';

const INPUT = { move: { x: 0, z: 0 }, sprint: false, jump: false };

/**
 * The input of `stepFoot` for a body that wants to go at (vx, vz) m/s: up to the walking pace the
 * stick is pushed part of the way; faster than that (hurrying off after a blow) it is a sprint.
 * Returns one shared object.
 */
export function wishToInput(vx, vz, out = INPUT) {
  const speed = Math.hypot(vx, vz);
  if (speed <= FOOT.walkSpeed) {
    out.move.x = vx / FOOT.walkSpeed;
    out.move.z = vz / FOOT.walkSpeed;
    out.sprint = false;
  } else {
    out.move.x = vx / speed;
    out.move.z = vz / speed;
    out.sprint = true;
  }
  out.jump = false;
  return out;
}

/**
 * Two bodies on foot ({ x, z }) closer than `min` metres: each steps back out of the other. `share`
 * is how much of the way `a` goes (0.5: both give way alike; 0: `a` does not budge, as someone on a
 * bicycle does not). Returns true if they were touching.
 */
export function stepApart(a, b, min, share = 0.5) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2);
  // Exactly on top of each other: any way out will do, the same one every time.
  const nx = d > 1e-6 ? dx / d : 1;
  const nz = d > 1e-6 ? dz / d : 0;
  const gap = min - d;
  a.x -= nx * gap * share;
  a.z -= nz * gap * share;
  b.x += nx * gap * (1 - share);
  b.z += nz * gap * (1 - share);
  return true;
}

/**
 * Is a body at (x, z) in the way of a circle of radius `r` at (cx, cz) moving at (vx, vz), now or
 * within `ahead` seconds? In reach, and the circle coming at it rather than leaving.
 */
export function inPathOf(x, z, bodyR, cx, cz, r, vx, vz, ahead) {
  const dx = x - cx;
  const dz = z - cz;
  const reach = r + bodyR + Math.hypot(vx, vz) * ahead;
  return dx * dx + dz * dz < reach * reach && dx * vx + dz * vz > 0;
}

// ---- Someone held up by something their head knows no way round ---------------------------------

export const PATIENCE = {
  /** Held up for this long (s), they try stepping round it. */
  wait: 1.2,
  /** How long one try lasts at the most (s). */
  trySec: 7,
  /** Counted as held up while covering less than this share of the ground they mean to. */
  share: 0.3,
  /** Counted as clear of it once they have made this share of their pace the way they were going, for `clearSec`. */
  free: 0.5,
  clearSec: 0.3,
  /** Clear of its end, they go straight on for this long (s) to get past it before thinking again. */
  pastSec: 2.6,
  /** While stepping round: how much sideways for each part forward. It slides them along what holds them. */
  aside: 0.9,
};

/** `mode`: walk (as their head says) | round (sidestepping to `side`) | past (straight on, beside it). */
export function createPatience() {
  return { mode: 'walk', held: 0, clear: 0, side: 0, left: 0, next: 1 };
}

/**
 * Once a frame for someone who would like to walk at `wanted` m/s and is covering ground at `actual`,
 * `forward` of it the way they were going when they were held up. Held up, they step round to one side, sliding along whatever it is until they are clear of its end,
 * go straight on past it, and then walk as they meant to; held up again on the way, they try the
 * other side. Returns the state (`mode`, `side`: 1 their right, -1 their left).
 */
export function tickPatience(p, dt, wanted, actual, forward = actual) {
  // Walking, any ground covered counts; getting round something, only ground made good.
  const held = wanted > 0.5 && (p.mode === 'walk' || p.mode === 'round' ? actual : forward) < wanted * PATIENCE.share;
  p.held = held ? p.held + dt : Math.max(0, p.held - dt * 2);
  if (p.mode === 'walk') {
    if (p.held > PATIENCE.wait) {
      p.mode = 'round';
      p.side = p.next;
      p.next = -p.next;
      p.left = PATIENCE.trySec;
      p.held = 0;
      p.clear = 0;
    }
    return p;
  }
  p.left -= dt;
  if (p.mode === 'round') {
    p.clear = forward > wanted * PATIENCE.free ? p.clear + dt : 0;
    if (p.held > PATIENCE.wait) {
      // No way round on this side.
      p.side = -p.side;
      p.held = 0;
    } else if (p.clear > PATIENCE.clearSec) {
      p.mode = 'past';
      p.left = PATIENCE.pastSec;
    } else if (p.left <= 0) {
      p.mode = 'walk';
    }
  } else if (p.held > PATIENCE.wait * 0.5) {
    // Past its end and held again: more of the same.
    p.mode = 'round';
    p.left = PATIENCE.trySec;
    p.held = 0;
    p.clear = 0;
  } else if (p.left <= 0) {
    p.mode = 'walk';
    p.held = 0;
  }
  return p;
}

/**
 * The wish (m/s) of someone getting round what holds them: (wx, wz) is the unit way they were going,
 * `speed` their pace. Written to `out` [vx, vz].
 */
export function detourWish(p, wx, wz, speed, out) {
  // With +yaw turning +Z toward +X, the right of (wx, wz) is (wz, -wx).
  const k = p.mode === 'round' ? p.side * PATIENCE.aside : 0;
  const x = wx + wz * k;
  const z = wz - wx * k;
  const n = Math.hypot(x, z) || 1;
  out[0] = (x / n) * speed;
  out[1] = (z / n) * speed;
  return out;
}
