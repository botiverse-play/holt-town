// Vehicle damage: how much an impact hurts, the stages a vehicle goes through, what each stage costs in
// performance, which parts come off, and when a wreck is replaced by a fresh vehicle. Pure logic.

/** Stages, in order. A vehicle only ever moves up until it is replaced. */
export const STAGE = { sound: 0, light: 1, medium: 2, heavy: 3, wrecked: 4 };

export const DAMAGE = {
  /** Impacts slower than this along the contact normal are scrapes and do nothing (m/s). */
  minImpact: 3,
  /** damage = gain * (speed - minImpact) ^ power: a 10 m/s hit costs a fifth, a 21 m/s hit three quarters. */
  gain: 0.0131,
  power: 1.4,
  /** Accumulated damage (0..1) at which each stage begins: light, medium, heavy, wrecked. */
  thresholds: [0.1, 0.35, 0.65, 1],
  /** After an impact, further impacts are ignored for this long: one crash is one hit (s). */
  graceSec: 0.3,
  /** A wreck is replaced after this long (s)... */
  respawnSec: 30,
  /** ...or after this long once the player is this far away (s, m). */
  farRespawnSec: 6,
  farDistance: 60,
  /** Nothing may stand this close to the spawn point when the fresh vehicle appears (m). */
  clearRadius: 4.5,
  /** The rider is put out once the wreck is slower than this, or after `ejectSec` at the latest (m/s, s). */
  ejectSpeed: 2.5,
  ejectSec: 2.5,
};

/** How easily each kind of vehicle is hurt (damage is divided by it), and its own scrape threshold. */
export const TOUGHNESS = {
  car: { toughness: 1, minImpact: DAMAGE.minImpact },
  /** An airframe is far more fragile than a car body; a firm landing under 2.2 m/s is still a landing. */
  heli: { toughness: 0.4, minImpact: 2.2 },
};

export function createDamage(kind = 'car') {
  return {
    kind,
    /** Accumulated damage, 0 (new) .. 1 (wrecked). */
    damage: 0,
    stage: STAGE.sound,
    /** Seconds left in which impacts are ignored. */
    grace: 0,
    /** Which way a bent car pulls: -1 (right), +1 (left), 0 not yet decided. */
    pullSide: 0,
    /** Seconds since it was wrecked. */
    wreckedFor: 0,
    /** Whether the rider has been put out of the wreck. */
    ejected: false,
    /** Impacts taken (also seeds which side a car pulls to). */
    hits: 0,
  };
}

/** Damage (0..1 of a whole vehicle) done by one impact at `speed` m/s along the contact normal. */
export function impactDamage(speed, kind = 'car') {
  const t = TOUGHNESS[kind] || TOUGHNESS.car;
  const over = Math.abs(speed) - t.minImpact;
  if (!(over > 0)) return 0;
  return (DAMAGE.gain * Math.pow(over, DAMAGE.power)) / t.toughness;
}

export function stageFor(damage) {
  const t = DAMAGE.thresholds;
  let stage = STAGE.sound;
  for (let i = 0; i < t.length; i++) if (damage >= t[i] - 1e-9) stage = i + 1;
  return stage;
}

/**
 * Which side of the vehicle was hit, from the contact normal in the vehicle's own frame
 * (`forward` and `left` components of the normal, which points from the obstacle to the vehicle).
 */
export function hitSide(forward, left) {
  if (Math.abs(forward) >= Math.abs(left)) return forward <= 0 ? 'front' : 'rear';
  return left <= 0 ? 'left' : 'right';
}

/**
 * Take one impact. Returns the change in stage as { from, to, damage } (the same object every call:
 * read it before the next), with `damage` 0 when the impact was a scrape or fell in the grace time.
 */
const RESULT = { from: 0, to: 0, damage: 0 };
export function applyImpact(state, speed, side = 'front') {
  RESULT.from = state.stage;
  RESULT.to = state.stage;
  RESULT.damage = 0;
  if (state.stage >= STAGE.wrecked || state.grace > 0) return RESULT;
  const d = impactDamage(speed, state.kind);
  if (d <= 0) return RESULT;
  state.hits++;
  state.grace = DAMAGE.graceSec;
  state.damage = Math.min(1, state.damage + d);
  state.stage = stageFor(state.damage);
  // The first bad knock decides which way the steering is bent: away from a side hit, else alternating.
  if (state.pullSide === 0 && state.stage >= STAGE.medium) {
    state.pullSide = side === 'left' ? -1 : side === 'right' ? 1 : state.hits % 2 ? 1 : -1;
  }
  RESULT.to = state.stage;
  RESULT.damage = d;
  return RESULT;
}

/** Advance the timers. */
export function tickDamage(state, dt) {
  if (state.grace > 0) state.grace = Math.max(0, state.grace - dt);
  if (state.stage >= STAGE.wrecked) state.wreckedFor += dt;
  return state;
}

/** What a stage does to a car, as the `condition` of src/logic/powertrain.js. One frozen object per stage and side. */
const CONDITIONS = [-1, 0, 1].map((side) => [
  Object.freeze({ power: 1, top: 1, pull: 0, dead: false }),
  Object.freeze({ power: 1, top: 1, pull: 0, dead: false }),
  Object.freeze({ power: 0.9, top: 0.94, pull: side * 0.03, dead: false }),
  Object.freeze({ power: 0.5, top: 0.6, pull: side * 0.12, dead: false }),
  Object.freeze({ power: 0, top: 0.6, pull: side * 0.12, dead: true }),
]);
export function carCondition(state) {
  return CONDITIONS[Math.sign(state.pullSide) + 1][state.stage];
}

/**
 * What a stage does to the helicopter: `lift` scales the thrust the rotor can give, `yaw` is a pedal
 * input it cannot trim out, `dead` means the engine has stopped and it falls.
 */
const HELI_CONDITIONS = [
  Object.freeze({ lift: 1, yaw: 0, dead: false }),
  Object.freeze({ lift: 1, yaw: 0, dead: false }),
  Object.freeze({ lift: 0.8, yaw: 0.06, dead: false }),
  // Hovering takes half of the full collective; this leaves a little over that: it flies, but barely climbs.
  Object.freeze({ lift: 0.46, yaw: 0.22, dead: false }),
  Object.freeze({ lift: 0, yaw: 0.5, dead: true }),
];
/** The same with the tail rotor gone: nothing holds the nose against the main rotor, whatever else still works. */
const NO_TAIL_YAW = 0.22;
const HELI_CONDITIONS_NO_TAIL = HELI_CONDITIONS.map((c) => (c.yaw >= NO_TAIL_YAW ? c : Object.freeze({ ...c, yaw: NO_TAIL_YAW })));
export function heliCondition(state, tailRotorGone = false) {
  return (tailRotorGone ? HELI_CONDITIONS_NO_TAIL : HELI_CONDITIONS)[state.stage];
}

/** Detachable parts of the helicopter (src/heli.js). The four main blades are bladeA..bladeD round the hub. */
export const HELI_PARTS = ['skidL', 'skidR', 'doorL', 'doorR', 'glass', 'tailRotor', 'bladeA', 'bladeB', 'bladeC', 'bladeD'];

/**
 * The parts that are gone once the helicopter has reached `stage` by a knock of `cause` on `side`:
 *   cause  'landing' (it came down hard: `side` is the side it leaned to, 'left' or 'right')
 *          'wall'    (it flew into something: `side` is where, as hitSide gives it)
 * Light: what took the knock - a skid; or the windscreen, the tail rotor, a door. Medium: all the glass
 * and both doors, and a blade if it was a wall (the disc is wider than the body: the blades strike first).
 * Heavy: the tail rotor and a blade. Wrecked: two more blades and a skid, so it lies over on its side.
 */
export function heliPartsLostAt(stage, cause = 'landing', side = 'left') {
  const lost = [];
  if (stage < STAGE.light) return lost;
  const skid = side === 'right' ? 'skidR' : 'skidL';
  if (cause === 'landing') lost.push(skid);
  else lost.push(side === 'front' ? 'glass' : side === 'rear' ? 'tailRotor' : side === 'left' ? 'doorL' : 'doorR');
  if (stage < STAGE.medium) return lost;
  for (const name of ['glass', 'doorL', 'doorR']) if (!lost.includes(name)) lost.push(name);
  if (cause === 'wall') lost.push('bladeA');
  if (stage < STAGE.heavy) return lost;
  for (const name of ['tailRotor', 'bladeA']) if (!lost.includes(name)) lost.push(name);
  if (stage < STAGE.wrecked) return lost;
  lost.push('bladeB', 'bladeC');
  if (!lost.includes(skid)) lost.push(skid);
  return lost;
}

/**
 * How a helicopter on the ground sits with skids missing: { roll (right side down, rad), drop (m) }.
 * With one gone it leans onto that side; with both gone it lies on its belly.
 */
const SAGS = [
  Object.freeze({ roll: 0, drop: 0 }),
  // Turned about the skid that is left until the far edge of the belly is nearly on the ground.
  Object.freeze({ roll: -0.3, drop: 0.25 }),
  Object.freeze({ roll: 0.3, drop: 0.25 }),
  Object.freeze({ roll: 0, drop: 0.55 }),
];
export function heliSag(leftGone, rightGone) {
  return SAGS[(leftGone ? 1 : 0) + (rightGone ? 2 : 0)];
}

/** Detachable parts of a car, by the stage at which each comes off. `near` / `far` are relative to the hit. */
export const CAR_PARTS = ['bumperF', 'bumperR', 'mirrorL', 'mirrorR', 'hood', 'boot', 'doorL', 'doorR', 'glass', 'wheel'];

/**
 * The parts that are gone once a car has reached `stage`, given the side of the hit that took it
 * there. Light: the bumper or mirror that took the knock, and one more small part. Medium: hood,
 * boot, doors and all the glass. Heavy: whatever small parts were left. Wrecked: a front wheel too.
 */
export function partsLostAt(stage, side = 'front') {
  const lost = [];
  if (stage < STAGE.light) return lost;
  const first = side === 'front' ? 'bumperF' : side === 'rear' ? 'bumperR' : side === 'left' ? 'mirrorL' : 'mirrorR';
  const second = side === 'front' || side === 'rear' ? 'mirrorL' : side === 'left' ? 'bumperF' : 'bumperR';
  lost.push(first, second);
  if (stage < STAGE.medium) return lost;
  lost.push('hood', 'boot', 'doorL', 'doorR', 'glass');
  if (stage < STAGE.heavy) return lost;
  for (const name of ['bumperF', 'bumperR', 'mirrorL', 'mirrorR']) if (!lost.includes(name)) lost.push(name);
  if (stage < STAGE.wrecked) return lost;
  lost.push('wheel');
  return lost;
}

/**
 * Whether the rider should be put out of the wreck now: it has slowed down, or enough time has passed.
 * (An aircraft passes `grounded`: nobody is put out in the air.)
 */
export function shouldEject(state, speed, grounded = true) {
  if (state.stage < STAGE.wrecked || state.ejected || !grounded) return false;
  return Math.abs(speed) < DAMAGE.ejectSpeed || state.wreckedFor >= DAMAGE.ejectSec;
}

/**
 * Whether a wreck should be replaced by a fresh vehicle at its spawn point now.
 *   playerDistance  from the player to the wreck (m)
 *   spawnClear      nothing is standing on the spawn point
 *   occupied        the player is still inside it
 */
export function shouldRespawn(state, playerDistance, spawnClear = true, occupied = false) {
  if (state.stage < STAGE.wrecked || occupied || !spawnClear) return false;
  if (state.wreckedFor >= DAMAGE.respawnSec) return true;
  return playerDistance >= DAMAGE.farDistance && state.wreckedFor >= DAMAGE.farRespawnSec;
}

/** Seconds until a wreck is replaced if the player stays close (0 when it is not a wreck). */
export function respawnCountdown(state) {
  return state.stage < STAGE.wrecked ? 0 : Math.max(0, DAMAGE.respawnSec - state.wreckedFor);
}
