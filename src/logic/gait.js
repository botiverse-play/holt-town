// Stride bookkeeping for the hero's legs. Pure logic.
//
// The engine's gait component latches each planted foot in world space; what it needs from the game is
// one cycle phase. That phase is advanced by distance covered (never by time while moving), so a stance
// foot stays where it landed and the legs cannot moon-walk. When the hero stops, the phase keeps turning
// until each foot has landed once more under the hips, then freezes.

export const GAIT = {
  /** Fraction of a cycle each foot spends on the ground. Below 0.5 = a jog with a short flight phase. */
  duty: 0.36,
  /** Metres covered per full cycle (two steps) at a crawl and at top speed. */
  strideSlow: 0.6,
  strideFast: 1.0,
  topSpeed: 3.6,
  /** Sprinting: top speed and the stride it is run with. Longer and quicker than the jog (4.8 against 3.6 cycles a second). */
  sprintSpeed: 5.76,
  strideSprint: 1.2,
  liftSprint: 0.15,
  /** Foot clearance at mid-swing. */
  liftSlow: 0.045,
  liftFast: 0.11,
  /** Cycles per second while shuffling the feet home after stopping. */
  settleHz: 2.4,
  /** Below this ground speed (m/s) the hero counts as standing. */
  movingSpeed: 0.25,
  /** Turning on the spot counts as travel: metres of stride per radian of yaw. */
  turnRadius: 0.25,
  /** Per-leg phase offsets, left then right. */
  legOffsets: [0, 0.5],
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap01 = (v) => ((v % 1) + 1) % 1;

/**
 * Stride length and foot lift for a ground speed. `sprint` (0..1) is how far the pace has opened up from
 * the jog to the sprint: it is a decision of whoever moves the body, not something read off the speed.
 */
export function strideFor(speed, sprint = 0) {
  const u = clamp01(Math.abs(speed) / GAIT.topSpeed);
  const k = clamp01(sprint);
  return {
    u,
    strideLength: lerp(lerp(GAIT.strideSlow, GAIT.strideFast, u), GAIT.strideSprint, k),
    stepHeight: lerp(lerp(GAIT.liftSlow, GAIT.liftFast, u), GAIT.liftSprint, k),
  };
}

/** How far a pace (the top speed in use, m/s) is from the jog toward the sprint, 0..1. */
export function sprintBlend(pace) {
  return clamp01((pace - GAIT.topSpeed) / (GAIT.sprintSpeed - GAIT.topSpeed));
}

/** Local phase of leg `i` in [0, 1): stance while < duty, swing after. */
export function legPhase(phase, i) {
  return wrap01(phase + GAIT.legOffsets[i]);
}

export function legInStance(phase, i) {
  return legPhase(phase, i) < GAIT.duty;
}

export function createStride() {
  // Both feet start parked under the hips.
  return { phase: 0, moving: false, held: [true, true], resumed: false };
}

/**
 * Advance the stride by one frame.
 * `distance` is the ground distance covered this frame (m), `turn` the yaw change (rad).
 * Sets `state.moving`, `state.held[i]` (foot parked under the hips: ignore the swing arc) and
 * `state.resumed` (true on the frame the hero sets off again).
 * `sprint` is the sprint blend (see `strideFor`).
 * Returns true when the gait has to be stepped this frame (false = fully at rest).
 */
export function advanceStride(state, dt, distance, turn = 0, sprint = 0) {
  const travel = Math.abs(distance) + Math.abs(turn) * GAIT.turnRadius;
  const moving = dt > 0 && travel / dt > GAIT.movingSpeed;
  state.resumed = moving && !state.moving;
  state.moving = moving;
  if (moving) {
    const speed = Math.abs(distance) / dt;
    state.phase = wrap01(state.phase + travel / strideFor(speed, sprint).strideLength);
    state.held[0] = false;
    state.held[1] = false;
    return true;
  }
  if (state.held[0] && state.held[1]) return false;
  const before = state.phase;
  const step = Math.min(0.2, GAIT.settleHz * dt);
  state.phase = wrap01(before + step);
  for (let i = 0; i < 2; i++) {
    // A leg touches down when its local phase wraps; with no ground speed it lands under the hips.
    if (legPhase(state.phase, i) < legPhase(before, i)) state.held[i] = true;
  }
  return true;
}

/**
 * How far the hips must sit below a straight-legged stand so a planted foot stays in reach over a
 * whole stance: the foot travels `duty * strideLength` relative to the body, half of it each way.
 */
export function hipDropFor(strideLength, legLength, margin = 0.02) {
  const reach = Math.min(legLength * 0.9, (GAIT.duty * strideLength) / 2 + margin);
  return legLength - Math.sqrt(legLength * legLength - reach * reach);
}

/**
 * Highest the hip joint may be above an ankle target that is `horizontal` metres away
 * so the leg (`legLength`) still reaches it.
 */
export function hipCeiling(horizontal, legLength) {
  const d = Math.min(Math.abs(horizontal), legLength * 0.92);
  return Math.sqrt(legLength * legLength - d * d);
}
