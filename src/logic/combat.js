// Fighting on foot: the moves, the combo state machine, who a blow reaches, how hard it lands, and the
// two bits of "feel" that follow a hit (the frozen frames and the camera shake). Pure logic.
//
// The swing test and the slide of a struck crate are the engine's own 2D hit helpers; they are plain
// maths with no renderer behind them, so this file still runs under `node --test`.
import { arcSweepFirstContact, knockbackDecay, stepKnockback } from '../../vendor/stage/hit.js';

const DEG = Math.PI / 180;

/**
 * One blow each. The character asset has no short attack clips, only long routines, so a move is a
 * window of one of them played faster: `from` .. `to` in clip seconds, the blow landing at `hit`.
 *   clip    part of the clip's name
 *   limb    the joint that does the hitting (where the spark appears)
 *   reach   how far from the body's centre the blow lands (m); arc: the sweep it covers (rad)
 *   power   1 = a jab; scales knockback, damage, frozen frames and shake
 *   lunge   fraction of walking speed the body drives forward until the blow lands
 *   ranged  nothing is swung at: at `hit` a pellet leaves the weapon (src/logic/weapons.js)
 * The weapon moves are windows of the same routines, with the reach and the weight of what is held.
 */
export const MOVES = {
  jab: { clip: 'JabCross', from: 1.3, hit: 1.52, to: 1.84, speed: 1.7, limb: 'Hand_L', reach: 1.15, arc: 80 * DEG, power: 1, lunge: 0.4 },
  hook: { clip: 'HeavyHook', from: 2.0, hit: 2.3, to: 2.78, speed: 1.65, limb: 'Hand_R', reach: 1.2, arc: 130 * DEG, power: 1.5, lunge: 0.35 },
  kick: { clip: 'HighKick', from: 1.15, hit: 1.5, to: 2.02, speed: 1.6, limb: 'Foot_R', reach: 1.4, arc: 90 * DEG, power: 2.4, lunge: 0.3 },
  // Wooden sword: quick, long, narrow.
  slash: { clip: 'SwordSlash', from: 2.38, hit: 2.78, to: 3.12, speed: 2, limb: 'Hand_R', reach: 1.75, arc: 100 * DEG, power: 2, lunge: 0.4 },
  cut: { clip: 'HeavyHook', from: 2.0, hit: 2.3, to: 2.78, speed: 1.75, limb: 'Hand_R', reach: 1.75, arc: 120 * DEG, power: 2.2, lunge: 0.35 },
  // Baseball bat: slower, a wide sweep, and it sends things a long way.
  swing: { clip: 'HeavyHook', from: 2.0, hit: 2.3, to: 2.78, speed: 1.3, limb: 'Hand_R', reach: 1.65, arc: 175 * DEG, power: 3.1, lunge: 0.3 },
  smash: { clip: 'SwordSlash', from: 2.38, hit: 2.78, to: 3.12, speed: 1.5, limb: 'Hand_R', reach: 1.65, arc: 150 * DEG, power: 3.6, lunge: 0.3 },
  // Slingshot: the draw is the held button (src/logic/weapons.js), so the move is only the letting go:
  // the pellet leaves on the frame it starts, and the arm follows through.
  shoot: { clip: 'HeavyHook', from: 2.295, hit: 2.3, to: 2.6, speed: 1.6, limb: 'Hand_R', reach: 0, arc: 0, power: 1, lunge: 0, ranged: true },
};

/** What repeated presses chain through, per way of fighting. */
export const CHAINS = {
  fists: ['jab', 'hook', 'kick'],
  sword: ['slash', 'cut'],
  bat: ['swing', 'smash'],
  sling: ['shoot'],
};

/** A press this long after a move ended still continues the chain (s); later it starts over. */
export const COMBO_GAP = 0.55;
/** A buffered press cuts the recovery short this long after the blow landed (s). */
export const CHAIN_AFTER = 0.07;

/** Seconds from the start of a move to its blow, and to its end. */
export const windupOf = (move) => (move.hit - move.from) / move.speed;
export const durationOf = (move) => (move.to - move.from) / move.speed;
/** Clip time `t` seconds into a move. */
export const clipTimeOf = (move, t) => move.from + t * move.speed;

export function createCombo() {
  return { move: null, index: -1, t: 0, struck: false, queued: false, rest: Infinity, count: 0 };
}

function startNext(c, chain) {
  c.index = c.index >= 0 && c.rest <= COMBO_GAP ? (c.index + 1) % chain.length : 0;
  c.count = c.index === 0 ? 1 : c.count + 1;
  c.move = chain[c.index];
  c.t = 0;
  c.struck = false;
  c.queued = false;
  c.rest = 0;
  return c.move;
}

/**
 * The attack button. Returns the id of the move that starts now, or null: in the middle of a move the
 * press is remembered and chains into the next one as soon as the blow has landed (see tickCombo).
 */
export function pressAttack(c, chain) {
  if (c.move) {
    c.queued = true;
    return null;
  }
  return startNext(c, chain);
}

/** Drop whatever is going on (got into a car, fell off an edge). */
export function cancelCombo(c) {
  c.move = null;
  c.index = -1;
  c.queued = false;
  c.rest = Infinity;
}

/**
 * Advance by `dt`. Fills `out`: strike (id of the move whose blow lands this frame, or null),
 * started (id of a chained move that begins this frame, or null), ended (the move ran out).
 */
export function tickCombo(c, dt, chain, out) {
  out.strike = null;
  out.started = null;
  out.ended = false;
  if (!c.move) {
    c.rest += dt;
    return out;
  }
  const move = MOVES[c.move];
  const hitAt = windupOf(move);
  c.t += dt;
  if (!c.struck && c.t >= hitAt) {
    c.struck = true;
    out.strike = c.move;
  }
  if (c.struck && c.queued && c.t >= hitAt + CHAIN_AFTER) {
    c.move = null;
    c.rest = 0;
    out.started = startNext(c, chain);
  } else if (c.t >= durationOf(move)) {
    c.move = null;
    c.queued = false;
    c.rest = 0;
    out.ended = true;
  }
  return out;
}

/** Closer than this the angle does not matter: the thing is against the body (m, squared). */
const CLOSE_SQ = 0.45 * 0.45;
/** A blow reaches things whose base is this far below the feet up to this far above them (m). */
const BELOW = 0.9;
const ABOVE = 1.5;

/**
 * Which of `targets` a blow from (x, y, z) facing `yaw` reaches. A target is { x, y, z, r, live };
 * indices of the ones reached are written to `out` (an array that is reused), nearest first.
 * Returns how many.
 */
export function meleeHits(x, y, z, yaw, move, targets, out) {
  out.length = 0;
  // The engine's sweep works in a plane with angles from +X; here that plane is XZ and yaw is from +Z.
  const start = Math.PI / 2 - yaw - move.arc / 2;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.live || t.y > y + ABOVE || t.y < y - BELOW) continue;
    if (arcSweepFirstContact(x, z, move.reach, start, move.arc, 1, CLOSE_SQ, t.x, t.z, t.r) >= 0) out.push(i);
  }
  const d2 = (i) => (targets[i].x - x) ** 2 + (targets[i].z - z) ** 2;
  if (out.length > 1) out.sort((a, b) => d2(a) - d2(b));
  return out.length;
}

/**
 * Where to face for an attack: toward the nearest live target within `range` that lies within `cone`
 * radians of `yaw` (the way the body faces, or the way the stick points), else `yaw` itself.
 */
export function aimYaw(x, y, z, yaw, targets, range = 2.3, cone = 65 * DEG) {
  let best = yaw;
  let bestD = Infinity;
  for (const t of targets) {
    if (!t.live || t.y > y + ABOVE || t.y < y - BELOW) continue;
    const dx = t.x - x;
    const dz = t.z - z;
    const d = Math.hypot(dx, dz) - t.r;
    if (d > range || d >= bestD) continue;
    const bearing = Math.atan2(dx, dz);
    let off = (bearing - yaw) % (Math.PI * 2);
    if (off > Math.PI) off -= Math.PI * 2;
    if (off < -Math.PI) off += Math.PI * 2;
    if (Math.abs(off) > cone) continue;
    best = bearing;
    bestD = d;
  }
  return best;
}

/** What a landed blow does, from the move (and, later, what is held): written to `out`. */
export function impactOf(move, out, weapon = null) {
  const power = move.power * (weapon ? weapon.power : 1);
  out.power = power;
  /** Frozen frames (s) and camera trauma (0..1): a jab is a tick, the last blow of a chain a thump. */
  out.stop = Math.min(0.12, 0.035 + 0.022 * power);
  out.trauma = Math.min(0.8, 0.22 + 0.13 * power);
  return out;
}

/** The way a struck thing is sent: away from the striker, pulled halfway toward where the striker faces. */
export function knockDirection(x, z, yaw, tx, tz, out) {
  let dx = tx - x;
  let dz = tz - z;
  const d = Math.hypot(dx, dz);
  dx = d > 1e-6 ? dx / d : 0;
  dz = d > 1e-6 ? dz / d : 0;
  dx += Math.sin(yaw);
  dz += Math.cos(yaw);
  const n = Math.hypot(dx, dz);
  out.x = n > 1e-6 ? dx / n : Math.sin(yaw);
  out.z = n > 1e-6 ? dz / n : Math.cos(yaw);
  return out;
}

// --- the things that get hit --------------------------------------------------------------------

/** Sizes and toughness. r: the circle a blow has to reach (m). */
export const PROPS = {
  dummy: { r: 0.34 },
  board: { r: 0.4 },
  crate: { r: 0.5, size: 0.8, hits: 3.2, slide: 0.55, respawn: 14 },
  cone: { r: 0.26, respawn: 16 },
  person: { r: 0.3 },
};

/** Take `power` off a crate's strength. Returns true when it breaks. */
export function damageCrate(crate, power) {
  crate.strength -= power;
  return crate.strength <= 0;
}

/** How quickly a shoved crate comes to rest (s). */
const SLIDE_TAU = 0.11;
/** Start a crate sliding `PROPS.crate.slide * power` metres along (dx, dz). `vel` is { x, y } in the XZ plane. */
export function startSlide(vel, dx, dz, power) {
  // A speed that dies away as exp(-t / tau) covers speed * tau in all.
  const speed = (PROPS.crate.slide * Math.min(2.5, power)) / SLIDE_TAU;
  vel.x = dx * speed;
  vel.y = dz * speed;
  return vel;
}

/**
 * One frame of that slide: writes the ground covered to `moved` ({ x, y }) and slows `vel` down.
 * Returns false once it has stopped. The same distance at any frame rate.
 */
export function stepSlide(vel, dt, moved) {
  const decay = knockbackDecay(dt, SLIDE_TAU);
  const k = SLIDE_TAU * (1 - decay);
  moved.x = vel.x * k;
  moved.y = vel.y * k;
  return stepKnockback(vel, decay, 0.02);
}

/** Launch velocity of something light (a traffic cone) struck along (dx, dz): forward and up. */
export function tossVelocity(dx, dz, power, out) {
  const p = Math.min(3.5, power);
  const along = 2.4 + 1.7 * p;
  out[0] = dx * along;
  out[1] = 2.6 + 0.9 * p;
  out[2] = dz * along;
  return out;
}

/** How fast a struck pedestrian is shoved (m/s). */
export function shoveSpeed(power) {
  return Math.min(5.2, 2.6 + 0.9 * power);
}

// --- frozen frames -------------------------------------------------------------------------------

/** Time runs this much slower while frames are frozen. */
export const HITSTOP_SCALE = 0.04;

export function createHitStop() {
  return { left: 0 };
}

export function addHitStop(stop, seconds) {
  stop.left = Math.max(stop.left, Math.min(0.14, seconds));
}

/** The game time that passes in `dt` real seconds: almost none while frames are frozen. */
export function hitStopDt(stop, dt) {
  if (stop.left <= 0) return dt;
  const frozen = Math.min(dt, stop.left);
  stop.left -= frozen;
  return dt - frozen + frozen * HITSTOP_SCALE;
}

// --- camera shake --------------------------------------------------------------------------------

export const SHAKE = { decay: 2.6, frequency: 13, maxOffset: 0.16 };

export function createShake() {
  return { trauma: 0, clock: 0 };
}

export function addTrauma(shake, amount) {
  shake.trauma = Math.max(0, Math.min(1, shake.trauma + Math.max(0, amount)));
}

/**
 * Advance by `dt` (real seconds) and write this frame's camera offset to `out` ([x, y, z], metres).
 * Trauma decays linearly and the offset goes with its square, so a hit is a sharp knock that is gone
 * in a moment; the offset is a sum of sines of the time, not random, so it is the same at any frame rate.
 */
export function stepShake(shake, dt, out) {
  if (shake.trauma <= 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return out;
  }
  shake.clock += dt;
  shake.trauma = Math.max(0, shake.trauma - SHAKE.decay * dt);
  const k = shake.trauma * shake.trauma * SHAKE.maxOffset;
  const w = shake.clock * SHAKE.frequency * Math.PI * 2;
  out[0] = (Math.sin(w * 1.07 + 0.4) * 0.65 + Math.sin(w * 2.31 + 1.9) * 0.35) * k;
  out[1] = (Math.sin(w * 1.37 + 2.1) * 0.65 + Math.cos(w * 2.73 + 0.7) * 0.35) * k;
  out[2] = (Math.cos(w * 0.93 + 1.1) * 0.65 + Math.sin(w * 2.11 + 3.2) * 0.35) * k;
  return out;
}
