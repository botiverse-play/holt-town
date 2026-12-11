// Flying the helicopter: what is underneath it, where it may land, pilot input -> collective / cyclic /
// pedal, and the step around the engine's rotorcraft model, which knows one ground height and no walls.
// No engine imports: the engine's step function is passed in (`evaluateHelicopterFlightStep3D`).
import { pushOut } from './collision.js';
import { WORLD, groundHeight, overWater } from './layout.js';

export const HELI_TUNING = {
  rotorRadius: 3.6,
  skidClearance: 0,
  gravity: 9.81,
  maxThrustAccel: 19.62,
  maxTiltRad: 0.4,
  tiltResponseRate: 3.2,
  linearDrag: 0.22,
  maxYawRate: 1.5,
  rotorSpinRate: 32,
};

export const HELI = {
  /** Fuselage + tail as a circle, for walls (m). */
  radius: 2.4,
  /** Half-width of the skids, for what counts as "underneath" (m). */
  footRadius: 1.5,
  climbRate: 6.5,
  sinkRate: 5.5,
  /** Sink rate held for the last metres before touchdown (m/s). */
  landingSink: 0.9,
  /** Limit on the vertical acceleration the collective asks for (m/s^2). */
  maxVerticalAccel: 4.5,
  ceiling: 75,
  /** How close the skids may come to a surface that cannot be landed on: water, roofs, slopes (m). */
  cushion: 1.3,
  /** A roof this little above the skids is stepped onto instead of being a wall (m). */
  stepUp: 0.4,
  /** Ground counts as flat when it rises less than this across the skids (m). */
  flatTolerance: 0.3,
  /** Stability assist: cyclic per m/s of unwanted speed. */
  assist: 0.3,
  /** Idle collective on the ground: rotor turning, no lift, cyclic and pedals locked by the sim. */
  idleCollective: 0.2,
};

/**
 * What is under a helicopter at (x, z) whose skids are at height y.
 *   colliders  the static and parked obstacles near it ({ kind, x, z, ..., top, deck? })
 * Returns { floor, landable, kind: 'ground' | 'slope' | 'water' | 'roof' | 'deck' }.
 * A collider whose top is above the skids is a wall, not a floor (see `heliWalls`).
 */
export function surfaceUnder(x, z, y, colliders = []) {
  let floor;
  let kind;
  if (overWater(x, z)) {
    floor = WORLD.waterY;
    kind = 'water';
  } else {
    floor = Math.max(0, groundHeight(x, z));
    const r = HELI.footRadius;
    const around = [groundHeight(x + r, z), groundHeight(x - r, z), groundHeight(x, z + r), groundHeight(x, z - r)];
    const flat = around.every((h) => Math.abs(Math.max(0, h) - floor) <= HELI.flatTolerance) && !overWater(x, z + r);
    kind = flat ? 'ground' : 'slope';
  }
  for (const c of colliders) {
    const top = c.deck ?? c.top ?? Infinity;
    if (top > y + HELI.stepUp || top < floor) continue;
    if (!pushOut(x, z, HELI.footRadius, c)[2]) continue;
    // A landing deck only counts with the whole undercarriage on it; anything else under a skid is a roof.
    const onDeck = c.deck != null && c.kind === 'box' && insideBox(x, z, c, HELI.footRadius * 0.7);
    if (top > floor || !onDeck) {
      floor = top;
      kind = onDeck ? 'deck' : 'roof';
    }
  }
  return { floor, landable: kind === 'ground' || kind === 'deck', kind };
}

function insideBox(x, z, box, margin) {
  const s = Math.sin(-(box.yaw || 0));
  const c = Math.cos(-(box.yaw || 0));
  const dx = x - box.x;
  const dz = z - box.z;
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  return Math.abs(lx) <= box.hx - margin && Math.abs(lz) <= box.hz - margin;
}

/** The colliders that stand higher than the skids: the helicopter cannot fly through these. */
export function heliWalls(y, colliders) {
  return colliders.filter((c) => (c.deck ?? c.top ?? Infinity) > y + HELI.stepUp);
}

/** A helicopter in perfect order (see heliCondition in src/logic/damage.js). */
/** The rotors as they are drawn: the main rotor's speed at full power (rad/s; slow enough not to strobe at 60 frames a second). */
export const ROTOR = {
  rate: 17,
  /** The tail rotor turns this much faster than the main rotor. */
  tailRatio: 2.3,
  /** Power while flown on the ground (idling), and how quickly power comes up when flown and runs down after (1/s). */
  idle: 0.6,
  spinUp: 1.6,
  runDown: 0.5,
};

/** Rotor power (0..1) a moment later: up to idle or full while flown, running down when left or wrecked. */
export function rotorPowerAfter(power, dt, flown, grounded, wrecked = false) {
  const target = flown && !wrecked ? (grounded ? ROTOR.idle : 1) : 0;
  return power + (target - power) * Math.min(1, dt * (flown ? ROTOR.spinUp : ROTOR.runDown));
}

/** The rotor's angle (rad, 0..2pi) after `dt` at `power`; `ratio` is ROTOR.tailRatio for the tail rotor. */
export function spinRotor(angle, power, dt, ratio = 1) {
  if (!(power > 0.01)) return angle;
  return (angle + ROTOR.rate * ratio * power * dt) % (Math.PI * 2);
}

export const SOUND_HELI = Object.freeze({ lift: 1, yaw: 0, dead: false });

/**
 * Pilot input -> the engine model's controls.
 *   input   { climb, forward, turn, bank } each in [-1, 1]: climb up, nose down, turn right, slide right
 *   surface what `surfaceUnder` returned
 * The collective holds a vertical speed and the cyclic is stabilised, so hands-off means hover. Over anything that cannot be landed
 * on, descent bottoms out on a cushion; over ground the last metres are flown at a gentle sink rate.
 */
export function heliControls(state, input, surface, tuning = HELI_TUNING, condition = SOUND_HELI) {
  // A dead engine: the model's own engine-off case. No lift, no control: it falls.
  if (condition.dead) return { collective01: 0, cyclicForward: 0, cyclicRight: 0, pedalYaw: 0, engineOn: false };
  const climb = Math.max(-1, Math.min(1, input.climb || 0));
  const forward = Math.max(-1, Math.min(1, input.forward || 0));
  const turn = Math.max(-1, Math.min(1, (input.turn || 0) - condition.yaw));
  const bank = Math.max(-1, Math.min(1, input.bank || 0));
  if (state.isGrounded && climb <= 0.05) {
    return { collective01: HELI.idleCollective, cyclicForward: 0, cyclicRight: 0, pedalYaw: 0 };
  }
  const height = state.y - surface.floor;
  let targetVy = climb > 0 ? climb * HELI.climbRate : climb * HELI.sinkRate;
  // Flare: the closer to the surface, the slower the descent.
  targetVy = Math.max(targetVy, -(HELI.landingSink + Math.max(0, height) * 0.6));
  if (!surface.landable) targetVy = Math.max(targetVy, (surface.floor + HELI.cushion - state.y) * 2.5);
  if (state.y > HELI.ceiling) targetVy = Math.min(targetVy, (HELI.ceiling - state.y) * 1.5);

  const g = tuning.gravity;
  const lift = Math.max(0.15, Math.cos(state.forwardTiltRad) * Math.cos(state.rightBankRad));
  // Vertical acceleration asked of the rotor, kept gentle so take-off is a lift and not a jump.
  // Checking a climb or a descent may be twice as firm as starting one.
  const raw = 2.2 * (targetVy - state.vy);
  const limit = HELI.maxVerticalAccel * (raw * state.vy < 0 ? 2 : 1);
  const push = Math.max(-limit, Math.min(limit, raw));
  const wanted = (g + push + tuning.linearDrag * 0.55 * state.vy) / lift;
  // A damaged rotor cannot give all of its thrust: with enough damage it can no longer hold a hover.
  const collective01 = Math.max(0, Math.min(1.2 * condition.lift, wanted / (tuning.maxThrustAccel * (state.groundEffectGain || 1))));

  // Stability assist. Hands off the stick, the nose comes up until the machine stands still; and with
  // no bank input it leans against any sideways drift, which is also what banks it into a turn at speed.
  const sin = Math.sin(state.yawRad);
  const cos = Math.cos(state.yawRad);
  const fwdSpeed = state.vx * sin + state.vz * cos;
  const rightSpeed = -state.vx * cos + state.vz * sin;
  const unit = (v) => Math.max(-1, Math.min(1, v));
  return {
    collective01,
    cyclicForward: Math.abs(forward) > 0.05 ? forward : unit(-fwdSpeed * HELI.assist),
    cyclicRight: Math.abs(bank) > 0.05 ? bank : unit(-rightSpeed * HELI.assist),
    pedalYaw: -turn, // +1 yaws left in the engine model
  };
}

/**
 * Advance the helicopter one frame.
 *   state    engine flight state (createHelicopterFlightState3D)
 *   input    { climb, forward, turn, bank }
 *   env      { collision (createCollisionWorld), obstacles?: extra colliders such as parked cars }
 *   simStep  the engine's evaluateHelicopterFlightStep3D
 *   condition  what damage has done to it ({ lift, yaw, dead }, see SOUND_HELI)
 * Returns { surface, height, hits, impact, landing }: `impact` is the speed (m/s) it struck a wall at
 * along the wall's normal (`nx`, `nz` in the result), `landing` the speed it came down onto a surface at.
 */
export function stepHeli(state, dt, input, env, simStep, tuning = HELI_TUNING, condition = SOUND_HELI) {
  const near = () => [...env.collision.query(state.x, state.z, HELI.radius + 1), ...(env.obstacles || [])];
  const before = surfaceUnder(state.x, state.z, state.y, near());
  const wasGrounded = state.isGrounded;
  const sinking = -state.vy;
  simStep(state, { dt, ...heliControls(state, input, before, tuning, condition), groundHeightY: before.floor, ...tuning });
  let landing = !wasGrounded && state.isGrounded ? Math.max(0, sinking) : 0;
  let impact = 0;
  let nx = 0;
  let nz = 0;

  // Walls: everything that stands higher than the skids.
  let hits = 0;
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const c of heliWalls(state.y, near())) {
      const [x, z, hit] = pushOut(state.x, state.z, HELI.radius, c);
      if (!hit) continue;
      const dx = x - state.x;
      const dz = z - state.z;
      const d = Math.hypot(dx, dz);
      state.x = x;
      state.z = z;
      if (d > 1e-6) {
        const vn = (state.vx * dx + state.vz * dz) / d;
        if (vn < 0) {
          state.vx -= (vn * dx) / d;
          state.vz -= (vn * dz) / d;
          if (-vn > impact) {
            impact = -vn;
            nx = dx / d;
            nz = dz / d;
          }
        }
      }
      hits++;
      moved = true;
    }
    if (!moved) break;
  }
  // The edge of the world.
  const half = WORLD.flightHalf;
  if (Math.abs(state.x) > half) {
    state.x = Math.sign(state.x) * half;
    state.vx = 0;
  }
  if (state.z < -half || state.z > WORLD.flightSouth) {
    state.z = Math.max(-half, Math.min(WORLD.flightSouth, state.z));
    state.vz = 0;
  }
  // Whatever the sideways move and the corrections ended above must not be sunk into.
  const surface = surfaceUnder(state.x, state.z, state.y, near());
  if (state.y < surface.floor) {
    state.y = surface.floor;
    if (state.vy < 0) {
      landing = Math.max(landing, -state.vy);
      state.vy = 0;
    }
  }
  return { surface, height: state.y - surface.floor, hits, impact, nx, nz, landing };
}

/** Ground speed (m/s). */
export function heliSpeed(state) {
  return Math.hypot(state.vx, state.vz);
}

/** Shut down on the ground: nothing moves any more. */
export function parkHeli(state) {
  state.vx = 0;
  state.vy = 0;
  state.vz = 0;
  state.yawRateRadPerSec = 0;
  state.forwardTiltRad = 0;
  state.rightBankRad = 0;
  return state;
}
