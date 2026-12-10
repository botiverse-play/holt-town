// Driving a car: input shaping, the step around the engine's single-track drift model, and the
// collision response that model does not have. No engine imports: the engine's step function is
// passed in (`evaluateBicycleDriftStep3D`), so this runs under `node --test` against the real sim.
import { SURFACE } from './layout.js';
import { POWERTRAIN, SOUND_CAR, driveInputs } from './powertrain.js';

/** Body measurements shared by the mesh, the sim and the collision circles (metres). */
export const CAR_FIT = {
  wheelbase: 2.6,
  track: 1.68,
  wheelRadius: 0.36,
  length: 4.3,
  width: 1.8,
};

export const CAR_TUNING = {
  wheelbase: CAR_FIT.wheelbase,
  wheelRadius: CAR_FIT.wheelRadius,
  steerResponseRate: 5.5,
  frontLateralGrip: 9.5,
  rearLateralGrip: 8.8,
};

/** Speed-proportional drag by surface (1/s): grass and gravel hold a car back without a hard speed cap. */
export const SURFACE_DRAG = {
  [SURFACE.road]: POWERTRAIN.linearDrag,
  [SURFACE.stone]: POWERTRAIN.linearDrag,
  [SURFACE.path]: 0.3,
  [SURFACE.grass]: 0.75,
};

/** The sim is stepped in slices no longer than this, so a car drives the same at 30, 60 and 120 frames a second. */
export const SIM_SLICE = 1 / 120;

/** The body as three circles along its length: [offset along heading, radius]. */
export const CAR_CIRCLES = [
  [1.25, 0.92],
  [0, 0.92],
  [-1.25, 0.92],
];

/** World-space collision circles of a car at (x, z, yaw): [{ x, z, r }]. */
export function carCircles(x, z, yaw) {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return CAR_CIRCLES.map(([o, r]) => ({ x: x + fx * o, z: z + fz * o, r }));
}

/** Stick -> the pedals and wheel of the engine model (see src/logic/powertrain.js). */
export function carControls(stick, forwardSpeed, handbrake = 0) {
  const c = driveInputs(stick, handbrake, forwardSpeed);
  return { throttle: c.throttle, steer: c.steer, brake: c.brake, handbrake01: c.handbrake01 };
}

/** The blocker that pushed the circle in the latest `pushCircle` call, if one did. */
let pushedBy = null;

function pushCircle(c, env) {
  let [x, z] = env.collision.resolve(c.x, c.z, c.r);
  pushedBy = null;
  for (const b of env.blockers || []) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < b.r + c.r && d > 1e-4) {
      x = b.x + ((x - b.x) / d) * (b.r + c.r);
      z = b.z + ((z - b.z) / d) * (b.r + c.r);
      pushedBy = b;
    }
  }
  if (env.constrain) [x, z] = env.constrain(x, z, c.r);
  return [x - c.x, z - c.z];
}

/**
 * Push a car's circles out of walls, other vehicles and the map edge. The body is moved as a whole
 * and the velocity into each obstacle is removed, so the car stops against a wall head-on and
 * scrapes along it at an angle. Returns the number of contacts.
 *
 * `contact`, when given, is filled with the hardest contact of the call: `speed` (m/s) the car was
 * closing at along the contact normal, the normal (`nx`, `nz`, pointing from the obstacle to the car)
 * and `other`, the blocker it was (null for a wall). `speed` is 0 when nothing was struck.
 */
export function resolveCar(state, env, contact) {
  let hits = 0;
  if (contact) {
    contact.speed = 0;
    contact.other = null;
  }
  for (let pass = 0; pass < 2; pass++) {
    let moved = false;
    for (const c of carCircles(state.x, state.z, state.yawRad)) {
      const [dx, dz] = pushCircle(c, env);
      const d = Math.hypot(dx, dz);
      if (d < 1e-6) continue;
      state.x += dx;
      state.z += dz;
      const nx = dx / d;
      const nz = dz / d;
      const vn = state.vx * nx + state.vz * nz;
      if (vn < 0) {
        state.vx -= vn * nx;
        state.vz -= vn * nz;
        if (contact && -vn > contact.speed) {
          contact.speed = -vn;
          contact.nx = nx;
          contact.nz = nz;
          contact.other = pushedBy;
        }
      }
      hits++;
      moved = true;
    }
    if (!moved) break;
  }
  return hits;
}

/** The engine model's input, reused every step. */
const SIM_INPUT = { dt: 0, groundHeightY: 0, ...CAR_TUNING };

/**
 * Advance a car one frame.
 *   state    engine drift state (createBicycleDriftState3D)
 *   stick    { x: right, y: forward }: y > 0 accelerates, y < 0 brakes and then reverses
 *   env      { collision, blockers, groundAt(x, z), surfaceAt(x, z), constrain(x, z, r) }
 *   simStep  the engine's evaluateBicycleDriftStep3D
 *   extra    { handbrake: 0..1, condition: what damage has done to the car (powertrain.js SOUND_CAR),
 *              out: filled with { braking } for the brake lights,
 *              contact: filled with the hardest impact of the frame (see resolveCar) }
 * Returns the number of contacts this frame.
 */
export function stepCar(state, dt, stick, env, simStep, extra) {
  const surface = env.surfaceAt ? env.surfaceAt(state.x, state.z) : SURFACE.road;
  const linearDrag = SURFACE_DRAG[surface] ?? POWERTRAIN.linearDrag;
  const handbrake = extra ? extra.handbrake || 0 : 0;
  const condition = (extra && extra.condition) || SOUND_CAR;
  const slices = Math.max(1, Math.min(12, Math.ceil(dt / SIM_SLICE - 1e-6)));
  SIM_INPUT.dt = dt / slices;
  SIM_INPUT.groundHeightY = env.groundAt(state.x, state.z);
  for (let i = 0; i < slices; i++) {
    driveInputs(stick, handbrake, state.forwardSpeed, condition, linearDrag, SIM_INPUT);
    simStep(state, SIM_INPUT);
  }
  if (extra && extra.out) extra.out.braking = SIM_INPUT.braking || handbrake > 0.5;
  const hits = resolveCar(state, env, extra ? extra.contact : undefined);
  if (hits > 0) {
    // Scraping costs speed; the sim re-derives its forward speed from this velocity next step.
    const scrub = Math.exp(-2.5 * dt);
    state.vx *= scrub;
    state.vz *= scrub;
    state.forwardSpeed = state.vx * Math.sin(state.yawRad) + state.vz * Math.cos(state.yawRad);
  }
  state.y = env.groundAt(state.x, state.z);
  return hits;
}

/** Bring a car to rest (the driver stepped out). */
export function parkCar(state) {
  state.vx = 0;
  state.vz = 0;
  state.forwardSpeed = 0;
  state.lateralSlipSpeed = 0;
  state.yawRateRadPerSec = 0;
  return state;
}
