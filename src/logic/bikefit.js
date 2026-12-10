// Bicycle geometry that the rider has to fit. Pure numbers, shared by the mesh (src/bike.js),
// the rider's pose (src/hero.js) and the tests.
//
// Bike frame: origin on the ground under the frame, +Y up, +Z forward, +X the rider's left. Metres.
// The hero is a big-headed chibi with ~35 cm legs and ~26 cm arms, so this is a small-wheeled bike:
// the pedals have to stay within leg reach of the saddle and the grips within arm reach of the shoulders.

export const BIKE_FIT = {
  wheelRadius: 0.26,
  rearZ: -0.42,
  frontZ: 0.46,
  bottomBracket: { y: 0.22, z: 0 },
  crankRadius: 0.09,
  pedalX: 0.11,
  /** Top of the saddle. */
  saddle: { y: 0.385, z: -0.14 },
  /** Where the rider's hip joints sit (the pelvis reaches ~12 cm below them). */
  hip: { y: 0.505, z: -0.13 },
  /** Handlebar grips. */
  grip: { x: 0.115, y: 0.64, z: 0.175 },
  /** The steering assembly pivots about a vertical axis at this Z. */
  steerZ: 0.3,
};

/**
 * Pedal centre in the bike frame. `side` is +1 for the rider's left pedal, -1 for the right;
 * the two crank arms are half a turn apart. A growing `crankAngle` carries the top pedal forward.
 */
export function pedalPosition(side, crankAngle, fit = BIKE_FIT) {
  return {
    x: side * fit.pedalX,
    y: fit.bottomBracket.y + side * fit.crankRadius * Math.cos(crankAngle),
    z: fit.bottomBracket.z + side * fit.crankRadius * Math.sin(crankAngle),
  };
}
