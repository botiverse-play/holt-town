// What happens when things with mass meet: the exchange between two vehicles, the spin an
// off-centre blow gives, how a pedestrian is thrown and gets up again, and when a knocked-over prop
// is tidied up. Pure: no engine imports. (What a traffic car's driver does after a blow is in
// src/logic/traffic.js.)

/** Masses (kg). A light thing is thrown by a heavy one and barely slows it. */
export const MASS = {
  hatch: 1050,
  sedan: 1300,
  pickup: 1600,
  van: 1900,
  person: 60,
};

export const IMPACT = {
  restitution: 0.22, // metal on metal: mostly a shove, a little bounce
  minShove: 0.8, // closing speed (m/s) below which two vehicles just lean on each other
  maxSpin: 4.5, // rad/s
};

const EXCHANGE = { impulse: 0, own: 0, other: 0 };

/**
 * A blow along the contact normal between `m1`, closing at `closing` m/s, and `m2`.
 * Returns (one shared object) the impulse (N s), the speed `m1` loses along the normal (`own`: more
 * than `closing` means it bounces back) and the speed `m2` gains (`other`).
 */
export function exchange(m1, m2, closing, e = IMPACT.restitution, out = EXCHANGE) {
  const j = closing > 0 ? ((1 + e) * closing * m1 * m2) / (m1 + m2) : 0;
  out.impulse = j;
  out.own = j / m1;
  out.other = j / m2;
  return out;
}

/**
 * Yaw rate (rad/s) a body of `mass` and plan size `length` x `width` picks up from `impulse`
 * landing `lever` metres off its centre (signed: the sign is the turn direction).
 */
export function spinFrom(impulse, lever, mass, length, width) {
  const inertia = (mass * (length * length + width * width)) / 12;
  const w = (impulse * lever) / inertia;
  return Math.max(-IMPACT.maxSpin, Math.min(IMPACT.maxSpin, w));
}

// ---- A pedestrian struck by a car: thrown, lies a moment, gets up -------------------------------

export const KNOCK = {
  minSpeed: 1.8, // m/s: slower than this a car just stops against a pedestrian
  lookAhead: 0.12, // s of travel a car is looked ahead by, so the throw comes before the bump
  lift: 2.2, // m/s upward at the least
  liftPerSpeed: 0.2,
  maxLift: 5.5,
  carry: 0.8, // share of the car's speed the body takes
  restSpeed: 0.4, // m/s: slower than this for `restHold` and the body has landed
  restHold: 0.35,
  maxFlightSec: 5,
  lieSec: 1.4,
  riseSec: 1.0,
  maxDown: 4, // pedestrians that may be down at once
};

/** `phase`: up | flying | lying | rising. */
export function createKnock() {
  return { phase: 'up', t: 0, still: 0 };
}

export function knockDown(k) {
  k.phase = 'flying';
  k.t = 0;
  k.still = 0;
  return k;
}

/**
 * Advance; `speed` is how fast the fastest part of the body still moves.
 * Returns what just happened: 'landed', 'rise' (starts to get up), 'up' (walks on) or null.
 */
export function tickKnock(k, dt, speed) {
  if (k.phase === 'up') return null;
  k.t += dt;
  if (k.phase === 'flying') {
    k.still = speed < KNOCK.restSpeed ? k.still + dt : 0;
    if (k.still >= KNOCK.restHold || k.t >= KNOCK.maxFlightSec) {
      k.phase = 'lying';
      k.t = 0;
      return 'landed';
    }
  } else if (k.phase === 'lying') {
    if (k.t >= KNOCK.lieSec) {
      k.phase = 'rising';
      k.t = 0;
      return 'rise';
    }
  } else if (k.t >= KNOCK.riseSec) {
    k.phase = 'up';
    k.t = 0;
    return 'up';
  }
  return null;
}

/** 0 (on the ground) .. 1 (standing) while rising, eased. */
export function riseBlend(k) {
  if (k.phase !== 'rising') return k.phase === 'up' ? 1 : 0;
  const u = Math.min(1, k.t / KNOCK.riseSec);
  return u * u * (3 - 2 * u);
}

/** Velocity a pedestrian leaves with when a car doing (vx, vz) hits them; (ax, az) points from the car to them. */
export function throwVelocity(vx, vz, ax, az, out = [0, 0, 0]) {
  const speed = Math.hypot(vx, vz);
  out[0] = vx * KNOCK.carry + ax * 1.2;
  out[1] = Math.min(KNOCK.maxLift, KNOCK.lift + speed * KNOCK.liftPerSpeed);
  out[2] = vz * KNOCK.carry + az * 1.2;
  return out;
}

// ---- Loose props: when one that has been knocked about is stood back up ------------------------

export const TIDY = {
  moved: 0.25, // m from where it stood (summed over the axes) that counts as knocked away
  upright: 0.95, // its own up axis along the world's: less than this and it lies or leans
  afterSec: 25, // stood back up after this long asleep with the player away
  radius: 60, // m: how far away the player has to be
};
