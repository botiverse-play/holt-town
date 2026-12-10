// Clip-free poses for the hero, as plain numbers in body space. Pure logic.
//
// Body space: +X is the character's left, +Y up, +Z forward, origin on the ground between the feet,
// lengths in metres, angles in radians. A positive pitch leans forward, a positive yaw turns the left
// side back, a positive roll tips toward the character's right.
// The engine side (src/hero.js) turns these into bone rotations and IK targets.

const TAU = Math.PI * 2;

/** One spine segment's extra rotation. */
const seg = (pitch = 0, yaw = 0, roll = 0) => ({ pitch, yaw, roll });

/**
 * Standing and walking, blended by `walk` (0 = idle, 1 = walking).
 *   time    seconds, drives the idle motion
 *   phase   stride cycle phase in [0, 1): 0 is the left foot touching down in front
 *   walk    0..1 walk blend
 *   effort  0..1 fraction of top speed
 *   breath  0..1 breathing waveform (from the engine's vitality wave)
 *   sprint  0..1 sprint blend: more lean, a bigger arm swing on bent elbows
 */
export function standingPose(time, phase, walk, effort, breath, sprint = 0) {
  const idle = 1 - walk;
  const leftLead = Math.cos(phase * TAU); // +1 left foot ahead, -1 right foot ahead
  const sway = Math.sin(time * 0.85);
  const run = sprint * walk;
  const swing = (0.45 + 0.5 * effort + 0.4 * sprint) * walk;
  const hang = 0.3 + 0.06 * breath * idle; // how far the arms stand off the body
  return {
    hips: {
      // Idle weight shift: the pelvis drifts over one foot and the unloaded side drops a little.
      dx: sway * 0.03 * idle,
      dy: -breath * 0.004 * idle + Math.cos(phase * 2 * TAU) * 0.012 * walk,
      dz: (0.03 * effort + 0.02 * sprint) * walk,
      ...seg((0.04 + 0.13 * effort + 0.12 * sprint) * walk, -(0.16 + 0.06 * sprint) * leftLead * walk, sway * 0.035 * idle),
    },
    spine: seg(0.02 * breath * idle + 0.06 * run, 0.1 * leftLead * walk, -sway * 0.03 * idle),
    chest: seg(-0.035 * breath * idle, 0.14 * leftLead * walk, -sway * 0.02 * idle),
    neck: seg(-0.03 * walk * effort - 0.06 * run, 0, 0),
    head: seg(0.015 * breath * idle - 0.05 * walk * effort - 0.08 * run, Math.sin(time * 0.47) * 0.16 * idle - 0.08 * leftLead * walk, 0),
    // Wrist direction from the shoulder (not normalised) and how straight the arm is (1 = locked).
    // The right arm comes forward with the left foot.
    armL: { dir: [hang, -1, -leftLead * swing + 0.04], straight: 0.97 - (0.14 * effort + 0.2 * sprint) * walk },
    armR: { dir: [-hang, -1, leftLead * swing + 0.04], straight: 0.97 - (0.14 * effort + 0.2 * sprint) * walk },
  };
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth01 = (v) => {
  const c = clamp01(v);
  return c * c * (3 - 2 * c);
};

/**
 * Off the ground in a jump or a fall: extend on the way up, tuck over the top, reach for the ground again.
 *   rise       vertical speed as a fraction of the take-off speed: 1 leaving the ground, 0 at the apex, negative falling
 *   clearance  metres of air under the soles
 * `feet.lift[i]` is how far each sole is drawn up (fraction of the leg length), `feet.fore` how far forward (m).
 * (The crouch before take-off and after landing is a hip drop on the standing pose: see `crouchDrop`.)
 */
export function airPose(time, rise, clearance) {
  const up = clamp01(rise);
  const down = clamp01(-rise);
  // Legs: straight while pushing off, drawn up over the top, let down again for the last half metre.
  const reach = rise < 0 ? smooth01(1 - clearance / 0.5) : 0;
  const tuck = smooth01(1 - up * 1.15) * (1 - reach);
  const flail = Math.sin(time * 9) * 0.04 * down;
  return {
    tuck,
    hips: { dx: 0, dy: 0, dz: 0, ...seg(0.1 * up + 0.16 * tuck, 0, 0) },
    spine: seg(0.05 * up + 0.12 * tuck, 0, 0),
    chest: seg(-0.1 * up + 0.08 * tuck, 0, 0),
    neck: seg(-0.06, 0, 0),
    head: seg(-0.14 * up - 0.1 * tuck + 0.08 * reach, 0, 0),
    feet: { lift: [0.5 * tuck, 0.36 * tuck], fore: 0.05 * tuck + 0.04 * reach, spread: 0.02 * tuck },
    // Arms: thrown up with the push, out to the sides over the top and on the way down.
    armL: { dir: [0.3 + 0.75 * tuck + 0.3 * down, 1.1 * up - 0.25 + flail, 0.3 * up + 0.1], straight: 0.9 },
    armR: { dir: [-0.3 - 0.75 * tuck - 0.3 * down, 1.1 * up - 0.25 - flail, 0.3 * up + 0.1], straight: 0.9 },
  };
}

/** How far the hips sink (fraction of the leg length) for a crouch amount 0..1: the wind-up and the landing. */
export function crouchDrop(crouch) {
  return 0.3 * smooth01(crouch);
}

/**
 * Seated on the bicycle. Hands and feet go to the grips and pedals by IK; this is the rest of the body.
 *   crank   crank angle in radians
 *   effort  0..1 fraction of top speed
 *   seat    hip-joint position in the bicycle's frame { y, z }
 *   steer   handlebar angle in radians: the shoulders turn with the bars so both hands keep their grip
 */
export function ridingPose(time, crank, effort, breath, seat, steer = 0) {
  const rock = Math.sin(crank) * (0.015 + 0.03 * effort);
  return {
    hips: { dx: 0, dy: seat.y, dz: seat.z, ...seg(0.3 + 0.06 * effort, 0, rock) },
    spine: seg(0.12 + 0.02 * breath, steer * 0.3, -rock * 0.6),
    chest: seg(0.1 - 0.02 * breath, steer * 0.4, -rock * 0.4),
    neck: seg(-0.2, 0, 0),
    head: seg(-0.26 - 0.06 * effort, Math.sin(time * 0.4) * 0.05 + steer * 0.1, 0),
  };
}
