// What happens when things with mass meet: the exchange between two vehicles, the spin an
// off-centre blow gives, how a struck traffic vehicle slides and recovers, how a pedestrian is
// thrown and gets up again, and when a loose body may go to sleep. Pure: no engine imports.

/** Masses (kg). A light thing is thrown by a heavy one and barely slows it. */
export const MASS = {
  hatch: 1050,
  sedan: 1300,
  pickup: 1600,
  van: 1900,
  'patrol-cruiser': 1500,
  'broadcast-van': 2400,
  'ambulance-van': 2600,
  'delivery-scooter': 190,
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

// ---- A struck traffic vehicle: knocked off its line, stands a moment, steers back ---------------

export const SHOVE = {
  friction: 7.5, // m/s^2: tyres sliding sideways
  spinFriction: 5, // rad/s^2
  standSec: 2.4, // how long it stands where it stopped
  recoverSec: 1.8, // back onto its line
};

/** Offset of a traffic vehicle from where its lane puts it. `phase`: idle | sliding | standing | recovering. */
export function createShove() {
  return { phase: 'idle', x: 0, z: 0, yaw: 0, vx: 0, vz: 0, w: 0, t: 0, fromX: 0, fromZ: 0, fromYaw: 0 };
}

/** Knock it: velocity (m/s) and spin (rad/s) add to whatever slide is already going on. */
export function shove(s, vx, vz, w) {
  if (s.phase === 'recovering') {
    // Hit again on its way back: carry on from where it is.
    s.phase = 'sliding';
  }
  s.vx += vx;
  s.vz += vz;
  s.w += w;
  s.phase = 'sliding';
  s.t = 0;
  return s;
}

/** Advance the slide. Returns true while the vehicle is off its line (its lane agent must stand still). */
export function tickShove(s, dt) {
  if (s.phase === 'idle') return false;
  s.t += dt;
  if (s.phase === 'sliding') {
    const speed = Math.hypot(s.vx, s.vz);
    const next = Math.max(0, speed - SHOVE.friction * dt);
    if (speed > 1e-6) {
      s.x += ((s.vx / speed) * (speed + next) * dt) / 2;
      s.z += ((s.vz / speed) * (speed + next) * dt) / 2;
      s.vx *= next / speed;
      s.vz *= next / speed;
    }
    const spin = Math.abs(s.w);
    const nextSpin = Math.max(0, spin - SHOVE.spinFriction * dt);
    s.yaw += (Math.sign(s.w) * (spin + nextSpin) * dt) / 2;
    s.w = Math.sign(s.w) * nextSpin;
    if (next === 0 && nextSpin === 0) {
      s.phase = 'standing';
      s.t = 0;
    }
  } else if (s.phase === 'standing') {
    if (s.t >= SHOVE.standSec) {
      s.phase = 'recovering';
      s.t = 0;
      s.fromX = s.x;
      s.fromZ = s.z;
      // The short way round.
      s.fromYaw = Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw));
    }
  } else {
    const u = Math.min(1, s.t / SHOVE.recoverSec);
    const k = 1 - u * u * (3 - 2 * u);
    s.x = s.fromX * k;
    s.z = s.fromZ * k;
    s.yaw = s.fromYaw * k;
    if (u >= 1) {
      s.phase = 'idle';
      s.x = s.z = s.yaw = s.vx = s.vz = s.w = 0;
      return false;
    }
  }
  return true;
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

// ---- Loose bodies: when they sleep, how many may be awake ---------------------------------------

export const SLEEP = {
  speed: 0.16, // m/s
  spin: 0.5, // rad/s
  holdSec: 0.6, // that slow for this long: asleep
  maxAwake: 14, // bodies simulated at once; the slowest go to sleep when more want in
  liveRadius: 46, // m from the player: beyond this a body is not in the simulation at all
  touch: 0.12, // m between two bodies that still counts as resting on each other
  homeSec: 25, // a knocked-over prop is stood back up after this long with the player away
  homeRadius: 60,
};

/** Count how long a body has been still; true when it may sleep. `b` needs a `still` field. */
export function tickSleep(b, dt, speed, spin) {
  b.still = speed < SLEEP.speed && spin < SLEEP.spin ? b.still + dt : 0;
  return b.still >= SLEEP.holdSec;
}

/** Index of the slowest of `speeds[0..count)`: the one to put to sleep when over budget. -1 if none. */
export function slowest(speeds, count) {
  let best = -1;
  for (let i = 0; i < count; i++) if (best < 0 || speeds[i] < speeds[best]) best = i;
  return best;
}
