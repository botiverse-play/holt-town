// The body on foot: walking, sprinting, jumping, and what it can stand on. Pure logic.
//
// It reads the same colliders the helicopter does ({ kind, x, z, ..., top, deck? }, see pieceColliders in
// layout.js) and splits them the same way (see surfaceUnder / heliWalls in flight.js): a collider whose
// top is above the feet is a wall, one whose top is at or below them is a floor when the body is over it.
// So a jump that lifts the feet past a crate's top turns the crate from a wall into something to land on.
import { pushOut } from './collision.js';
import { GAIT, sprintBlend } from './gait.js';
import { PUSH } from './push.js';

export const FOOT = {
  radius: 0.36,
  walkSpeed: GAIT.topSpeed,
  sprintSpeed: GAIT.sprintSpeed,
  /** How quickly the pace opens up to a sprint and settles back (m/s per second). */
  paceRate: 7,
  gravity: 22,
  /** Height the soles reach in a standing jump (m). */
  jumpApex: 1.7,
  /** The crouch between pressing jump and leaving the ground (s). */
  windup: 0.07,
  /** A press this long before landing still jumps (s). */
  buffer: 0.14,
  /** A surface this little above the soles is stepped onto: kerbs when walking ... */
  stepUp: 0.3,
  /** ... and an edge just missed when in the air. */
  ledge: 0.12,
  /** Steering in the air: fraction of the wanted change in velocity made per second. */
  airControl: 3,
  /** How long the landing crouch takes to stand up again (s). */
  landTime: 0.22,
  /** Following the ground while walking (1/s). */
  snapRate: 14,
};

/** Speed the body leaves the ground at (m/s). */
export const JUMP_SPEED = Math.sqrt(2 * FOOT.gravity * FOOT.jumpApex);
/** The highest surface a standing jump from `y = 0` can end on (m). */
export const JUMP_REACH = FOOT.jumpApex + FOOT.ledge;

/** The height a collider can be stood on at: its landing deck if it has one, else its highest point. */
export const topOf = (c) => c.deck ?? c.top ?? Infinity;

function over(c, x, z) {
  if (c.kind === 'circle') return Math.hypot(x - c.x, z - c.z) <= c.r;
  const sin = Math.sin(-(c.yaw || 0));
  const cos = Math.cos(-(c.yaw || 0));
  const dx = x - c.x;
  const dz = z - c.z;
  return Math.abs(dx * cos + dz * sin) <= c.hx && Math.abs(-dx * sin + dz * cos) <= c.hz;
}

const tolerance = (grounded) => (grounded ? FOOT.stepUp : FOOT.ledge);

/**
 * What the soles at height `y` have under them at (x, z): { floor, on }.
 *   colliders  the obstacles nearby
 *   ground     the height of the terrain (or pier) there
 * `on` is the collider stood on, or null for the ground.
 */
export function footSurface(x, z, y, colliders, ground, grounded = true) {
  let floor = ground;
  let on = null;
  const reach = y + tolerance(grounded);
  for (const c of colliders) {
    const top = topOf(c);
    if (top > reach || top <= floor || !over(c, x, z)) continue;
    floor = top;
    on = c;
  }
  return { floor, on };
}

/**
 * The colliders that stand higher than the soles: these cannot be walked or jumped through. (One that
 * says where its underside is, a loose thing in the air, is in the way only below the head.)
 */
export function footWalls(y, colliders, grounded = true) {
  const reach = y + tolerance(grounded);
  return colliders.filter((c) => topOf(c) > reach && !(c.bottom >= y + PUSH.height));
}

/** A body standing at (x, y, z). The caller may keep its own fields on the same object. */
export function createFootBody(x, y, z) {
  return resetFootBody({ x, y, z }, x, y, z);
}

/** Put the body down at rest (spawn, stepping out of a vehicle). */
export function resetFootBody(body, x, y, z) {
  Object.assign(body, {
    x, y, z,
    vx: 0, vy: 0, vz: 0,
    grounded: true,
    pace: FOOT.walkSpeed,
    floor: y,
    on: null,
    windup: 0, // > 0 while crouching for the jump
    buffer: 0, // > 0 while a jump press is remembered
    landed: 0, // > 0 while standing up from a landing
    impact: 0, // speed of the last landing (m/s)
    airTime: 0,
  });
  return body;
}

/**
 * Advance the body one frame.
 *   input  { move: { x, z } world direction with length <= 1, sprint: boolean, jump: boolean (pressed this frame) }
 *   env    { near(x, z) -> colliders within a metre and a half of a point (static and parked ones; `top`
 *            missing = endlessly tall; one with `loose` set is a loose thing, see src/logic/push.js),
 *            groundAt(x, z) -> terrain / pier height, constrain(x, z, prev) -> [x, z] kept on the map }
 * Returns { dx, dz, launched, landed, touched }: the ground distance covered, what happened this frame,
 * and the loose things walked into: [{ c, nx, nz, closing }] with (nx, nz) pointing from the thing to
 * the body and `closing` the speed (m/s) the body came at it with. Null when there were none.
 */
export function stepFoot(body, dt, input, env) {
  const b = body;
  const move = input.move || { x: 0, z: 0 };
  const amount = Math.min(1, Math.hypot(move.x, move.z));
  const prev = { x: b.x, z: b.z };
  b.buffer = input.jump ? FOOT.buffer : Math.max(0, b.buffer - dt);
  b.landed = Math.max(0, b.landed - dt);

  // Horizontal velocity: the feet decide at once on the ground; in the air the body mostly keeps what it had.
  if (b.grounded) {
    const wanted = input.sprint && amount > 0.05 ? FOOT.sprintSpeed : FOOT.walkSpeed;
    b.pace += Math.max(-FOOT.paceRate * dt, Math.min(FOOT.paceRate * dt, wanted - b.pace));
    b.vx = move.x * b.pace;
    b.vz = move.z * b.pace;
  } else if (amount > 0.05) {
    const k = Math.min(1, FOOT.airControl * dt);
    b.vx += (move.x * b.pace - b.vx) * k;
    b.vz += (move.z * b.pace - b.vz) * k;
  }
  let x = b.x + b.vx * dt;
  let z = b.z + b.vz * dt;

  // Walls: everything that stands higher than the soles (plus what may be stepped onto).
  const around = env.near(x, z);
  const walls = footWalls(b.y, around, b.grounded);
  let touched = null;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const c of walls) {
      const res = pushOut(x, z, FOOT.radius, c);
      if (!res[2]) continue;
      // Speed into the wall is lost, so a jump from against a crate goes up, not over it.
      const nx = res[0] - x;
      const nz = res[1] - z;
      const d = Math.hypot(nx, nz);
      const vn = d > 1e-9 ? (b.vx * nx + b.vz * nz) / d : 0;
      if (c.loose && d > 1e-9) {
        // Something loose: it is told how hard it was walked into (once, the hardest of the passes).
        touched ||= [];
        let t = touched.find((o) => o.c === c);
        if (!t) touched.push((t = { c, nx: nx / d, nz: nz / d, closing: 0 }));
        if (-vn > t.closing) t.closing = -vn;
      }
      if (vn < 0) {
        b.vx -= (vn * nx) / d;
        b.vz -= (vn * nz) / d;
      }
      x = res[0];
      z = res[1];
      moved = true;
    }
    if (!moved) break;
  }
  if (env.constrain) [x, z] = env.constrain(x, z, prev);
  b.x = x;
  b.z = z;

  // Vertical.
  const out = { dx: x - prev.x, dz: z - prev.z, launched: false, landed: false, touched };
  const surface = footSurface(x, z, b.y, around, env.groundAt(x, z), b.grounded);
  b.floor = surface.floor;
  b.on = surface.on;
  if (b.grounded) {
    if (b.windup > 0) {
      b.windup -= dt;
      if (b.windup <= 0) out.launched = true;
    } else if (b.buffer > 0) {
      b.windup = FOOT.windup;
      b.buffer = 0;
    }
    if (out.launched) {
      b.windup = 0;
      b.grounded = false;
      b.vy = JUMP_SPEED;
      b.airTime = 0;
      b.landed = 0;
    } else if (surface.floor < b.y - FOOT.stepUp) {
      // Walked off an edge.
      b.grounded = false;
      b.vy = 0;
      b.airTime = 0;
    } else {
      b.y += (surface.floor - b.y) * Math.min(1, dt * FOOT.snapRate);
    }
  }
  if (!b.grounded) {
    // Exact for a constant pull, so the arc is the same at any frame rate.
    b.y += b.vy * dt - 0.5 * FOOT.gravity * dt * dt;
    b.vy -= FOOT.gravity * dt;
    b.airTime += dt;
    if (b.y <= surface.floor) {
      b.y = surface.floor;
      if (b.vy <= 0) {
        b.grounded = true;
        b.impact = -b.vy;
        b.landed = FOOT.landTime;
        b.vy = 0;
        out.landed = true;
      }
    }
  }
  return out;
}

/** 0..1: how deep the body is crouched right now (winding up for a jump, or absorbing a landing). */
export function crouchOf(body) {
  if (body.windup > 0) return 1 - body.windup / FOOT.windup;
  if (body.landed > 0) return (body.landed / FOOT.landTime) * Math.min(1, body.impact / JUMP_SPEED);
  return 0;
}

/** 0..1: how far the body's pace has opened up from the jog to the sprint. */
export function sprintOf(body) {
  return sprintBlend(body.pace);
}
