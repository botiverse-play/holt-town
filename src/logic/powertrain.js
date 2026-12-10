// What the driver's feet and hands ask of a car: pedals, the engine's pull over the speed range, how
// far the front wheels may turn at speed. Pure numbers in, numbers out; src/logic/drive.js feeds them to
// the engine's single-track model, which integrates the motion.

export const POWERTRAIN = {
  /** Top speed on tarmac, where the engine's pull equals the drag (m/s; 21 m/s is 76 km/h). */
  topSpeed: 21,
  /** Pull at a standstill, full throttle (m/s^2). It fades with the square of speed / top speed. */
  peakAccel: 8.5,
  reverseSpeed: 6,
  reverseAccel: 6,
  brakeDecel: 11,
  /** Drag that grows with speed (1/s) and with its square (1/m): the second is fixed inside the engine model. */
  linearDrag: 0.07,
  aeroDrag: 0.012,
  /** Tyres and drivetrain: a constant deceleration whenever no pedal is pressed (m/s^2). */
  rollingResistance: 0.7,
  /** Below this speed S or W in the other direction stops braking and starts driving (m/s). */
  stopSpeed: 0.5,
  /** Below this speed a car with no pedal pressed is held, so it stays where it is left (m/s). */
  holdSpeed: 0.6,
  maxSteerRad: 0.56,
  /** Sideways acceleration the front tyres give before the steering is held back (m/s^2). */
  cornerAccel: 9.5,
  wheelbase: 2.6,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Drag deceleration at `speed` on a surface whose speed-proportional drag is `linearDrag` (m/s^2). */
export function dragAt(speed, linearDrag = POWERTRAIN.linearDrag) {
  const v = Math.abs(speed);
  return linearDrag * v + POWERTRAIN.aeroDrag * v * v;
}

/**
 * Forward pull at full throttle (m/s^2) at `speed`, for a car whose engine gives `power` (0..1 of the
 * peak) and tops out at `top` m/s. Strong from rest, fading to exactly the tarmac drag at top speed,
 * which is what makes `top` the speed the car settles at on the road and less than that on grass.
 */
export function driveAccel(speed, top = POWERTRAIN.topSpeed, power = 1) {
  const u = clamp(Math.abs(speed) / top, 0, 1.2);
  const fade = u * u;
  return Math.max(0, POWERTRAIN.peakAccel * power * (1 - fade)) + dragAt(top) * Math.min(1, fade);
}

/** Pull in reverse at `speed` (m/s^2): fades to nothing at the reverse top speed. */
export function reverseAccel(speed, power = 1) {
  const u = clamp(Math.abs(speed) / POWERTRAIN.reverseSpeed, 0, 1);
  return POWERTRAIN.reverseAccel * power * (1 - u * u) + dragAt(speed) * u;
}

/**
 * The largest front-wheel angle (rad) at `speed`: full lock while manoeuvring, then only as much as
 * the tyres can hold, so the same stick turns the car less and less the faster it goes.
 */
export function steerLimit(speed) {
  const v = Math.abs(speed);
  if (v < 1e-3) return POWERTRAIN.maxSteerRad;
  return Math.min(POWERTRAIN.maxSteerRad, Math.atan((POWERTRAIN.cornerAccel * POWERTRAIN.wheelbase) / (v * v)));
}

/**
 * Stick -> pedals, written into `out` (no allocation):
 *   throttle  -1..1  drive forward (> 0) or in reverse (< 0)
 *   brake     0..1   foot brake
 *   braking   true while the driver is on the brake pedal (brake lights)
 * Pushing against the direction of travel brakes; only once the car has all but stopped does the
 * same push drive it the other way. No pedal: rolling resistance, then a hold at rest.
 */
export function pedals(stickY, forwardSpeed, out = {}) {
  const y = clamp(stickY, -1, 1);
  out.throttle = 0;
  out.brake = 0;
  out.braking = false;
  if (Math.abs(y) < 0.05) {
    out.brake = Math.abs(forwardSpeed) < POWERTRAIN.holdSpeed ? 0.5 : POWERTRAIN.rollingResistance / POWERTRAIN.brakeDecel;
    return out;
  }
  const against = y > 0 ? forwardSpeed < -POWERTRAIN.stopSpeed : forwardSpeed > POWERTRAIN.stopSpeed;
  if (against) {
    out.brake = Math.abs(y);
    out.braking = true;
  } else {
    out.throttle = y;
  }
  return out;
}

/** A car in perfect order: full power, full speed, tracks straight, engine running. */
export const SOUND_CAR = Object.freeze({ power: 1, top: 1, pull: 0, dead: false });

/**
 * Everything the engine model is told for one step, written into `out`:
 *   stick      { x: right, y: forward }
 *   handbrake  0..1
 *   condition  { power, top, pull, dead } (see SOUND_CAR): what damage has done to the car
 *   linearDrag the surface's speed-proportional drag (1/s)
 */
export function driveInputs(stick, handbrake, forwardSpeed, condition = SOUND_CAR, linearDrag = POWERTRAIN.linearDrag, out = {}) {
  pedals(stick.y, forwardSpeed, out);
  const top = POWERTRAIN.topSpeed * condition.top;
  if (condition.dead) out.throttle = 0;
  // A bent car pulls to one side in proportion to how fast it rolls.
  const drift = condition.pull * Math.min(1, Math.abs(forwardSpeed) / 6);
  out.steer = clamp(-stick.x + drift, -1, 1); // +1 steers left in the engine model
  out.handbrake01 = clamp(handbrake || 0, 0, 1);
  out.engineAccel = out.throttle < 0 ? reverseAccel(forwardSpeed, condition.power) / 0.62 : driveAccel(forwardSpeed, top, condition.power);
  out.maxSpeed = top * 1.05;
  out.maxReverseSpeed = POWERTRAIN.reverseSpeed;
  out.brakeDecel = POWERTRAIN.brakeDecel;
  out.maxSteerRad = steerLimit(forwardSpeed);
  out.rollingDrag = linearDrag;
  return out;
}
