// A body on foot meeting something loose (a crate, a cone, a bin, a parcel): what the walker's feet
// see of it, how fast it is pushed along, when it is knocked away instead, and when it is the loose
// thing that knocks the walker down. Pure: no engine imports.
//
// The body on foot (src/logic/foot.js) treats a loose thing as a wall that gives way: it may not walk
// into it, and whatever speed it walks into it with, the thing is driven ahead at a share of that
// speed that falls with its mass. The walker then covers no more ground than the thing does, so a
// heavy crate slows them down, and a crate that is itself against a wall stops them.

export const PUSH = {
  /** The walker's own weight (kg): what a thing is weighed against. */
  body: 60,
  /** How much harder a kilogram on the ground is to keep moving than one carried. */
  drag: 3,
  /** Heavier than this (kg) and a walker does not move it at all. */
  maxMass: 90,
  /** Walking into it slower than this (m/s) is leaning on it: nothing moves. */
  minClosing: 0.2,
  /** Closing faster than this (m/s) it is struck, not pushed: between a walk (3.6) and a sprint (5.76). */
  kickSpeed: 4.6,
  /** How much of a blow comes back out (a light hollow thing off a shin). */
  bounce: 0.3,
  lift: 0.9,
  liftPerSpeed: 0.12,
  maxLift: 2.4,
  /** A walker is this tall (m): a thing wholly above that is not in their way. */
  height: 1.5,
  /** A loose thing standing within this of upright keeps its own outline; otherwise it is a round heap. */
  upright: 0.94,
  /** Moving into someone at least this fast (m/s), with at least this momentum (kg m/s), knocks them down. */
  fellSpeed: 4,
  fellMomentum: 55,
};

/** Speed (m/s) a thing of `mass` is driven at by a walker closing on it at `closing`. */
export function pushPace(mass, closing) {
  if (!(mass <= PUSH.maxMass) || closing < PUSH.minClosing) return 0;
  return (closing * PUSH.body) / (PUSH.body + PUSH.drag * mass);
}

const MEET = { kind: 'none', speed: 0, lift: 0, keep: 1 };

/**
 * A walker closing at `closing` m/s on a loose thing of `mass` kg, with their feet on the ground or
 * not. Returns (one shared object)
 *   kind   'none' (too heavy, or only leaning), 'push' (driven ahead at `speed`), 'kick' (struck: it
 *          leaves at `speed` with `lift` upward)
 *   keep   the share of their pace the walker is left with after a kick
 */
export function meet(mass, closing, grounded = true, out = MEET) {
  out.kind = 'none';
  out.speed = 0;
  out.lift = 0;
  out.keep = 1;
  // In the air there is nothing to push off from: a jump at a crate lands on it, or stops against it.
  if (!grounded || !(mass <= PUSH.maxMass) || closing < PUSH.minClosing) return out;
  if (closing < PUSH.kickSpeed) {
    out.kind = 'push';
    out.speed = pushPace(mass, closing);
    return out;
  }
  const m = PUSH.body;
  out.kind = 'kick';
  out.speed = ((1 + PUSH.bounce) * m * closing) / (m + mass);
  out.lift = Math.min(PUSH.maxLift, PUSH.lift + PUSH.liftPerSpeed * closing) * Math.min(1, Math.sqrt(8 / Math.max(1, mass)));
  out.keep = (m - PUSH.bounce * mass) / (m + mass);
  return out;
}

/** Does a loose thing of `mass` kg arriving at `speed` m/s knock a person off their feet? */
export function fells(mass, speed) {
  return speed >= PUSH.fellSpeed && mass * speed >= PUSH.fellMomentum;
}

/**
 * What a walker's feet see of a box-shaped loose body: a collider of src/logic/collision.js with the
 * heights it spans. `position` [x, y, z] is its middle, `rotation` [x, y, z, w], `half` its half
 * extents. Standing upright it is its own outline (a box turned by its yaw); lying or tumbling, a
 * circle around it. Written into `out` and returned.
 */
export function looseCollider(position, rotation, half, out = {}) {
  const [qx, qy, qz, qw] = rotation;
  // The rotation's rows: how much of each of the box's own axes lies along world x, y and z.
  const xx = 1 - 2 * (qy * qy + qz * qz);
  const xy = 2 * (qx * qy - qz * qw);
  const xz = 2 * (qx * qz + qy * qw);
  const yx = 2 * (qx * qy + qz * qw);
  const yy = 1 - 2 * (qx * qx + qz * qz);
  const yz = 2 * (qy * qz - qx * qw);
  const zx = 2 * (qx * qz - qy * qw);
  const zy = 2 * (qy * qz + qx * qw);
  const zz = 1 - 2 * (qx * qx + qy * qy);
  const ey = Math.abs(yx) * half[0] + Math.abs(yy) * half[1] + Math.abs(yz) * half[2];
  out.x = position[0];
  out.z = position[2];
  out.top = position[1] + ey;
  out.bottom = position[1] - ey;
  if (yy >= PUSH.upright) {
    out.kind = 'box';
    out.hx = half[0];
    out.hz = half[2];
    out.yaw = Math.atan2(xz, zz);
    out.r = Math.hypot(half[0], half[2]);
  } else {
    const ex = Math.abs(xx) * half[0] + Math.abs(xy) * half[1] + Math.abs(xz) * half[2];
    const ez = Math.abs(zx) * half[0] + Math.abs(zy) * half[1] + Math.abs(zz) * half[2];
    out.kind = 'circle';
    out.r = Math.max(ex, ez);
  }
  return out;
}
