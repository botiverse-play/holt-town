// Street traffic as real cars. The engine's traffic network stays the driver's brain: it decides which
// lane a car is on, how far along it and how fast (signals, following distance). Everything here is what
// turns that into a car: where the lane runs, how a body with two axles follows a point moving along
// it (so the wheels roll and the front ones steer), what the driver does about things the network
// does not know of (a parked car in the lane, the player), what they do after being hit, and where a
// replacement car may appear without being seen. Pure: no engine imports.
import { CAR_FIT } from './drive.js';

export const TRAFFIC = {
  /** Speed on an open road (m/s); the lanes' own limit is the same. */
  cruise: 7.5,
  /** How far ahead of the front bumper a driver looks for things in the way (m), and how finely. */
  lookAhead: 15,
  sampleStep: 1,
  /** Half the width of the strip a car needs free (m). */
  halfWidth: 1.05,
  /** A driver stops this far short of what is in the way (m), braking at `brake` (m/s^2). */
  stopMargin: 3.4,
  brake: 3.6,
  /** Going around something: sideways offsets tried (m, + is the car's left), how steeply it pulls out
   *  (m sideways per m forwards) and how fast it passes (m/s). */
  offsets: [2.4, -2.4, 3.8, -3.8],
  pullOut: 0.5,
  passSpeed: 4.2,
  /** Before pulling back in, the lane has to be free from this far behind the front bumper (m). */
  pullInBehind: 3,
  /** After a knock: how long the driver sits there (s), and how long they try to get back (s). */
  waitSec: 2.2,
  recoverSec: 16,
  /** Back on the lane means this close to it (m) and this nearly along it (rad). */
  rejoinLateral: 1.3,
  rejoinHeading: 0.4,
  /** Driving back: how far along the lane the driver aims (m) and how fast they go (m/s). */
  recoverAim: 7,
  recoverSpeed: 3.4,
  /** A lane car that runs into something at more than this (m/s) has had a crash, not a nudge. */
  bumpSpeed: 1.2,
  /** Out of sight: further than `far` from the viewer, or behind them and further than `near` (m). */
  far: 62,
  near: 30,
  /** Half the angle the viewer sees, with a margin (rad). */
  halfView: 1.05,
  /** A replacement keeps this far from every other car (m). */
  spawnGap: 14,
  /** A car whose driver gave up is cleared away once it has stood this long out of sight (s). */
  clearSec: 6,
  /** How many cars that used to be traffic may stand about the town before the oldest is cleared. */
  maxLeft: 4,
};

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---- where the lanes run ----------------------------------------------------------------------------

/**
 * Compile lanes ([{ id, points: [[x, z], ...], next: [id, ...] }], as in src/logic/layout.js) for
 * sampling. The same polylines are given to the engine's network, which measures distance the same way.
 */
export function createRoute(lanes) {
  const byId = new Map();
  for (const lane of lanes) {
    const cum = new Float64Array(lane.points.length);
    for (let i = 1; i < lane.points.length; i++) {
      cum[i] = cum[i - 1] + Math.hypot(lane.points[i][0] - lane.points[i - 1][0], lane.points[i][1] - lane.points[i - 1][1]);
    }
    byId.set(lane.id, { id: lane.id, points: lane.points, cum, length: cum[cum.length - 1], next: lane.next || [] });
  }
  return { lanes: [...byId.values()], byId };
}

/** The point `dist` metres along one lane (clamped to its ends), into `out` = { x, z, yaw }. */
export function lanePose(lane, dist, out = {}) {
  const { points, cum } = lane;
  const s = clamp(dist, 0, lane.length);
  let lo = 0;
  let hi = cum.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[lo + 1];
  const t = clamp((s - cum[lo]) / Math.max(1e-6, cum[lo + 1] - cum[lo]), 0, 1);
  out.x = a[0] + (b[0] - a[0]) * t;
  out.z = a[1] + (b[1] - a[1]) * t;
  out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
  return out;
}

/**
 * The point `dist` metres along lane `laneId`, running on into the lane after it (the first of its
 * `next`) past its end. `out` = { x, z, yaw, laneId, dist }, the last two saying where that point is.
 */
export function routePose(route, laneId, dist, out = {}) {
  let lane = route.byId.get(laneId);
  let s = Math.max(0, dist);
  for (let guard = 0; guard < 8 && s > lane.length && lane.next.length; guard++) {
    s -= lane.length;
    lane = route.byId.get(lane.next[0]);
  }
  lanePose(lane, s, out);
  out.laneId = lane.id;
  out.dist = Math.min(s, lane.length);
  return out;
}

/**
 * The point of one lane nearest to (x, z): { dist, x, z, yaw, lateral, gap }. `lateral` is how far
 * (x, z) is to the left (+) or right (-) of the lane there, `gap` the plain distance.
 */
export function projectOnLane(lane, x, z, out = {}) {
  const { points, cum } = lane;
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-9) continue;
    const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / len2, 0, 1);
    const px = a[0] + dx * t;
    const pz = a[1] + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      const len = Math.sqrt(len2);
      out.dist = cum[i] + len * t;
      out.x = px;
      out.z = pz;
      out.yaw = Math.atan2(dx, dz);
      // Left of a heading (sin, cos) is (cos, -sin).
      out.lateral = ((x - px) * dz - (z - pz) * dx) / len;
    }
  }
  out.gap = best;
  out.laneId = lane.id;
  return out;
}

/** The lane that passes nearest to (x, z), projected as `projectOnLane` does. */
export function nearestLane(route, x, z, out = {}) {
  const probe = {};
  let best = Infinity;
  for (const lane of route.lanes) {
    projectOnLane(lane, x, z, probe);
    if (probe.gap < best) {
      best = probe.gap;
      Object.assign(out, probe);
    }
  }
  return out;
}

// ---- a body with two axles following a point on the lane ------------------------------------------

/** The follower: front axle (fx, fz), heading, and what the car's mesh needs (see `stepFollow`). */
export function createFollow() {
  return { fx: 0, fz: 0, x: 0, z: 0, yaw: 0, speed: 0, yawRate: 0, steer: 0, spin: 0, roll: 0, pitch: 0 };
}

/** Stand the follower at the car pose (x, z, yaw), at rest. */
export function placeFollow(f, x, z, yaw, spin = 0) {
  const half = CAR_FIT.wheelbase / 2;
  f.x = x;
  f.z = z;
  f.yaw = yaw;
  f.fx = x + Math.sin(yaw) * half;
  f.fz = z + Math.cos(yaw) * half;
  f.speed = 0;
  f.yawRate = 0;
  f.steer = 0;
  f.roll = 0;
  f.pitch = 0;
  f.spin = spin;
  return f;
}

const STEER_LIMIT = 0.62; // rad: as far as the front wheels turn
const STEER_RATE = 9; // 1/s: how quickly the wheel is turned
const SUSPENSION_RATE = 9; // 1/s, the same as the engine's car model

/**
 * Move the front axle to (tx, tz); the rear axle is dragged along behind it, as a real one is (it
 * can only roll the way the body points). From that follow, for one frame of `dt` seconds:
 *   x, z, yaw   the middle of the car and its heading
 *   speed       along the heading (m/s)
 *   spin        wheel angle (rad): the distance rolled divided by the wheel's radius
 *   steer       front wheel angle (rad, + left): the way the front axle is actually going, relative
 *               to the body; on a bend of radius R it settles at asin(wheelbase / R)
 *   roll, pitch body lean out of the bend and dive under braking, with the signs and sizes of the
 *               engine's car model (`accel` is the acceleration along the lane, m/s^2)
 */
export function stepFollow(f, tx, tz, dt, accel = 0) {
  const wb = CAR_FIT.wheelbase;
  const rx = f.fx - Math.sin(f.yaw) * wb;
  const rz = f.fz - Math.cos(f.yaw) * wb;
  const mx = tx - f.fx;
  const mz = tz - f.fz;
  const hx = tx - rx;
  const hz = tz - rz;
  const reach = Math.hypot(hx, hz);
  const yaw = reach > 1e-6 ? Math.atan2(hx, hz) : f.yaw;
  // The rear axle rolls up to one wheelbase behind the front one: that is how far the car has gone.
  const rolled = reach - wb;
  const turned = wrap(yaw - f.yaw);
  f.fx = tx;
  f.fz = tz;
  f.yaw = yaw;
  f.x = tx - Math.sin(yaw) * (wb / 2);
  f.z = tz - Math.cos(yaw) * (wb / 2);
  f.spin = (f.spin + rolled / CAR_FIT.wheelRadius) % (Math.PI * 2000);
  if (dt > 0) {
    f.speed = rolled / dt;
    f.yawRate = turned / dt;
    const moved = Math.hypot(mx, mz);
    // Standing still the wheels stay as they were turned.
    const want = moved > 1e-5 ? clamp(wrap(Math.atan2(mx, mz) - yaw), -STEER_LIMIT, STEER_LIMIT) : f.steer;
    f.steer += (want - f.steer) * (1 - Math.exp(-STEER_RATE * dt));
    const blend = 1 - Math.exp(-SUSPENSION_RATE * dt);
    f.roll += (clamp(((f.speed * f.yawRate) / 9.81) * 0.085, -0.16, 0.16) - f.roll) * blend;
    f.pitch += (clamp(-accel * 0.0055, -0.1, 0.1) - f.pitch) * blend;
  }
  return f;
}

// ---- what the network does not see ----------------------------------------------------------------

/** How far a car that is `off` to the side and heading for `target` has moved over `d` metres on. */
function offsetAt(off, target, d) {
  return off + clamp(target - off, -TRAFFIC.pullOut * Math.max(0, d), TRAFFIC.pullOut * Math.max(0, d));
}

const PROBE = {};

/**
 * How far ahead of the front bumper the first thing in the way is (m), Infinity for an open road.
 *   laneId, dist   where the car's middle is on the route
 *   off, target    how far to the side of the lane it is now and where it is heading (m, + left)
 *   obstacles      circles { x, z, r }
 *   freeAt(x, z)   optional: false where a car cannot go at all (a wall, off the road); asked only
 *                  for points off the lane
 *   behind         start this far behind the bumper (m), there on the lane itself: "is there room to
 *                  pull back in"
 */
export function corridorGap(route, laneId, dist, off, target, obstacles, freeAt = null, behind = 0) {
  const nose = dist + CAR_FIT.length / 2;
  for (let d = -behind; d <= TRAFFIC.lookAhead; d += TRAFFIC.sampleStep) {
    routePose(route, laneId, nose + d, PROBE);
    const side = d < 0 ? target : offsetAt(off, target, d);
    const x = PROBE.x + Math.cos(PROBE.yaw) * side;
    const z = PROBE.z - Math.sin(PROBE.yaw) * side;
    if (freeAt && Math.abs(side) > 0.3 && !freeAt(x, z)) return Math.max(0, d);
    for (const o of obstacles) {
      const reach = o.r + TRAFFIC.halfWidth;
      const dx = o.x - x;
      const dz = o.z - z;
      if (dx * dx + dz * dz < reach * reach) return Math.max(0, d);
    }
  }
  return Infinity;
}

/** The fastest a driver goes with `gap` metres of free road ahead: they can still stop short of it. */
export function speedForGap(gap, cruise = TRAFFIC.cruise) {
  if (!(gap > TRAFFIC.stopMargin)) return 0;
  return Math.min(cruise, Math.sqrt(2 * TRAFFIC.brake * (gap - TRAFFIC.stopMargin)));
}

const PLAN = { target: 0, gap: Infinity, speed: 0 };

/**
 * What a driver on the lane does about what is ahead: carry on, slow down and stop, or go around.
 * Arguments as `corridorGap`; `cruise` is their open-road speed. Returns (one shared object)
 * { target, gap, speed }: the sideways offset to head for, the free road on that line, and the
 * fastest they may go.
 */
export function planAhead(route, laneId, dist, off, target, obstacles, freeAt, cruise = TRAFFIC.cruise) {
  // The lane itself, from a little behind the bumper when the car is out of it.
  const out = Math.abs(off) > 0.05 || target !== 0;
  let best = 0;
  let gap = corridorGap(route, laneId, dist, off, 0, obstacles, null, out ? TRAFFIC.pullInBehind : 0);
  if (gap !== Infinity) {
    // Something is in the lane: keep to the way round already chosen while it stays open, else look for one.
    const tried = target !== 0 ? [target, ...TRAFFIC.offsets.filter((o) => o !== target)] : TRAFFIC.offsets;
    for (const side of tried) {
      const g = corridorGap(route, laneId, dist, off, side, obstacles, freeAt);
      if (g === Infinity) {
        best = side;
        gap = g;
        break;
      }
    }
    // No way round: stay behind it. A car already out of the lane waits where it is.
    if (gap !== Infinity && out) {
      best = target;
      gap = corridorGap(route, laneId, dist, off, target, obstacles, freeAt);
    }
  }
  PLAN.target = best;
  PLAN.gap = gap;
  PLAN.speed = speedForGap(gap, best !== 0 || out ? Math.min(cruise, TRAFFIC.passSpeed) : cruise);
  return PLAN;
}

/** Move the sideways offset toward its target as the car rolls `ds` metres forward. */
export function easeOffset(off, target, ds) {
  const step = TRAFFIC.pullOut * Math.max(0, ds);
  return off + clamp(target - off, -step, step);
}

// ---- the driver -------------------------------------------------------------------------------------

/**
 * A traffic car's driver. `mode`:
 *   lane        on the network: it decides speed and place
 *   knocked     hit and sliding: nobody is in control
 *   waiting     come to rest after a knock: sitting there with the hazard lights on
 *   recovering  driving back to the lane
 *   stalled     given up: the car stands where it is, hazard lights on, until it is cleared away
 *   wreck       burnt out
 *   free        taken by the player: an ordinary car from now on, nobody's traffic
 */
export function createDriver() {
  return { mode: 'lane', t: 0, reversing: false };
}

/** Whether this car still counts as traffic: someone is driving it or about to again. */
export function isDriven(d) {
  return d.mode === 'lane' || d.mode === 'knocked' || d.mode === 'waiting' || d.mode === 'recovering';
}

/** The car was struck hard enough to be moved. Returns true if that took it off the network. */
export function knockDriver(d) {
  const wasOnLane = d.mode === 'lane';
  if (isDriven(d)) {
    d.mode = 'knocked';
    d.t = 0;
    d.reversing = false;
  }
  return wasOnLane;
}

/** The player got in. Returns true if the town has lost a traffic car by it (so one is owed). */
export function takeOver(d) {
  const owed = isDriven(d);
  d.mode = 'free';
  d.t = 0;
  return owed;
}

/** Put a driver back on the lane (a replacement car, or one that has driven back). */
export function joinLane(d) {
  d.mode = 'lane';
  d.t = 0;
  d.reversing = false;
}

/**
 * Advance the driver of a car that is off the network.
 *   facts { moving, wrecked, stage, onLane }: still sliding; burnt out; damage stage (src/logic/damage.js);
 *         back on the lane with room to join it
 * Returns the mode it changed to this frame, or null.
 */
export function tickDriver(d, dt, facts) {
  const before = d.mode;
  d.t += dt;
  if (isDriven(d) && d.mode !== 'lane' && facts.wrecked) d.mode = 'wreck';
  else if (d.mode === 'knocked') {
    if (!facts.moving) d.mode = 'waiting';
  } else if (d.mode === 'waiting') {
    // A car that barely runs is not driven on: heavy damage (stage 3) and worse.
    if (d.t >= TRAFFIC.waitSec) d.mode = facts.stage >= 3 ? 'stalled' : 'recovering';
  } else if (d.mode === 'recovering') {
    if (facts.onLane) d.mode = 'lane';
    else if (d.t >= TRAFFIC.recoverSec) d.mode = 'stalled';
  }
  if (d.mode === before) return null;
  d.t = 0;
  d.reversing = false;
  return d.mode;
}

/** Whether a car at `lateral` metres from the lane, `heading` radians off its direction, is back on it. */
export function backOnLane(lateral, heading) {
  return Math.abs(lateral) <= TRAFFIC.rejoinLateral && Math.abs(wrap(heading)) <= TRAFFIC.rejoinHeading;
}

const STICK = { x: 0, y: 0 };

/**
 * The stick (x: steer right, y: forward; as the player's) that drives a car at (x, z, yaw), going
 * `speed` m/s forward, toward the point (tx, tz) on its lane: straight at it when it is ahead,
 * backing round first when it is behind. `d` is the driver (it remembers that it is backing).
 */
export function recoverStick(d, x, z, yaw, speed, tx, tz, out = STICK) {
  const err = wrap(Math.atan2(tx - x, tz - z) - yaw);
  // Start backing when the lane is well behind; stop once the nose has come round to it.
  if (!d.reversing && Math.abs(err) > 1.9) d.reversing = true;
  else if (d.reversing && Math.abs(err) < 0.9) d.reversing = false;
  if (d.reversing) {
    // Going backwards the nose swings the other way: steer away from the target.
    out.x = clamp(err * 1.6, -1, 1);
    out.y = speed > -TRAFFIC.recoverSpeed * 0.6 ? -0.7 : 0;
    return out;
  }
  // Yaw grows to the left; the stick's x is "steer right".
  out.x = clamp(-err * 1.6, -1, 1);
  const pace = TRAFFIC.recoverSpeed * (Math.abs(err) > 0.8 ? 0.6 : 1);
  // Still rolling backwards: the same pedal brakes first.
  out.y = speed < pace ? 0.45 : 0;
  return out;
}

// ---- replacements -----------------------------------------------------------------------------------

/**
 * Whether the ground point (x, z) is behind the viewer's back and not close: `viewer` is
 * { x, z, dx, dz }, where they are and the way they look (need not be unit; zero means "unknown").
 */
export function behindViewer(x, z, viewer) {
  const ox = x - viewer.x;
  const oz = z - viewer.z;
  const d = Math.hypot(ox, oz);
  const look = Math.hypot(viewer.dx || 0, viewer.dz || 0);
  if (d < TRAFFIC.near || look < 1e-6) return false;
  return (ox * viewer.dx + oz * viewer.dz) / (d * look) < Math.cos(TRAFFIC.halfView);
}

/** Whether the viewer cannot see the ground point (x, z): it is behind them, or simply far away. */
export function outOfSight(x, z, viewer) {
  return Math.hypot(x - viewer.x, z - viewer.z) >= TRAFFIC.far || behindViewer(x, z, viewer);
}

const SPOT = {};

/**
 * Where a replacement car may join the traffic: a place on a lane the viewer cannot see, with
 * `TRAFFIC.spawnGap` clear of every car in `taken` ([{ x, z }]). Prefers a place behind the viewer's
 * back, the further the better; failing that the farthest one in front of them. Returns
 * { laneId, dist, x, z, yaw } or null if there is none right now.
 */
export function pickSpawn(route, taken, viewer, step = 6) {
  let best = null;
  let bestScore = -Infinity;
  for (const lane of route.lanes) {
    for (let s = 4; s <= lane.length - 4; s += step) {
      lanePose(lane, s, SPOT);
      if (!outOfSight(SPOT.x, SPOT.z, viewer)) continue;
      let crowded = false;
      for (const c of taken) {
        if (Math.hypot(c.x - SPOT.x, c.z - SPOT.z) < TRAFFIC.spawnGap) {
          crowded = true;
          break;
        }
      }
      if (crowded) continue;
      const d = Math.hypot(SPOT.x - viewer.x, SPOT.z - viewer.z);
      const score = behindViewer(SPOT.x, SPOT.z, viewer) ? 1e6 + Math.min(d, TRAFFIC.far + 10) : d;
      if (score > bestScore) {
        bestScore = score;
        best = { laneId: lane.id, dist: s, x: SPOT.x, z: SPOT.z, yaw: SPOT.yaw };
      }
    }
  }
  return best;
}
