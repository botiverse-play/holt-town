// Weapons: what there is, what is carried and held, what lies in reach, and the slingshot's shot.
// Pure logic. The blows themselves are moves in src/logic/combat.js (CHAINS has one chain per weapon).

const DEG = Math.PI / 180;

/** `chain` names the combo in CHAINS. `ranged`: it throws a pellet instead of landing a blow. */
export const WEAPONS = {
  sword: { label: '木剑', chain: 'sword' },
  bat: { label: '球棒', chain: 'bat' },
  sling: {
    label: '弹弓',
    chain: 'sling',
    ranged: {
      // A pellet flies flat and fast for `flat` seconds, then drops: see FLIGHT below and `flightOf`.
      speed: [36, 66], // m/s off the pouch: a tap .. a full draw
      power: [1, 2.2], // what it lands with, likewise
      tap: 0.14, // held no longer than this (s), it is a tap: the least shot
      full: 0.9, // held this long, the sling is fully drawn
      flat: 0.5, // s of flat flight: 18 m of it for a tap, 32 m fully drawn
      flatGravity: 2, // pull during it (m/s^2): 0.25 m of drop by its end, whatever the draw
      gravity: 22, // pull after it: past its effective range a pellet visibly comes down
      drag: 0.02, // 1/s during the flat flight ...
      lateDrag: 1, // ... and after it
      elevation: 1.5 * DEG, // a shot at nothing in particular leaves at this angle
      range: 22, // not aiming, it aims itself at a thing this near (m) ...
      cone: 14 * DEG, // ... and this close to dead ahead
      life: 3.5,
    },
  },
};
export const FISTS = { label: '拳', chain: 'fists' };

/** Weapons carried besides the fists: keys 2 and 3. */
export const CARRY_SLOTS = 2;
/** A weapon on the ground can be picked up from this far (m). */
export const PICKUP_REACH = 1.6;

/** `held` is 0 for the fists, n for the weapon in slot n - 1. */
export function createInventory() {
  return { slots: new Array(CARRY_SLOTS).fill(null), held: 0 };
}

/** Id of the weapon in hand, or null for the fists. */
export function heldWeapon(inv) {
  return inv.held > 0 ? inv.slots[inv.held - 1] : null;
}

/** The combo the attack button runs now. */
export function chainOf(inv) {
  const id = heldWeapon(inv);
  return id ? WEAPONS[id].chain : FISTS.chain;
}

/** Keys 1, 2, 3 -> `n` 0, 1, 2. Returns true if what is in hand changed (an empty slot cannot be chosen). */
export function selectSlot(inv, n) {
  if (n < 0 || n > CARRY_SLOTS || n === inv.held) return false;
  if (n > 0 && !inv.slots[n - 1]) return false;
  inv.held = n;
  return true;
}

/** One button for all of it (touch): fists -> first weapon -> second -> fists. Returns true if it changed. */
export function cycleSlot(inv) {
  for (let k = 1; k <= CARRY_SLOTS; k++) {
    const n = (inv.held + k) % (CARRY_SLOTS + 1);
    if (n === 0 || inv.slots[n - 1]) return selectSlot(inv, n);
  }
  return false;
}

/**
 * Pick weapon `id` up and take it in hand. With a free slot it goes there; with both full it takes the
 * place of the weapon in hand (of the first one, if the fists are up). One of a kind is enough: a second
 * sword is left where it lies. Returns { taken, dropped }: `dropped` is the id put down to make room.
 */
export function pickUp(inv, id, out = {}) {
  out.taken = false;
  out.dropped = null;
  if (!WEAPONS[id] || inv.slots.includes(id)) return out;
  let slot = inv.slots.indexOf(null);
  if (slot < 0) {
    slot = inv.held > 0 ? inv.held - 1 : 0;
    out.dropped = inv.slots[slot];
  }
  inv.slots[slot] = id;
  inv.held = slot + 1;
  out.taken = true;
  return out;
}

/** Put down what is in hand. Returns its id, or null if the hands were empty. */
export function dropHeld(inv) {
  const id = heldWeapon(inv);
  if (!id) return null;
  inv.slots[inv.held - 1] = null;
  inv.held = 0;
  return id;
}

/**
 * Index of the nearest live pickup ({ id, x, z, live }) within `reach` of (x, z), or -1.
 * One already carried (`inv`) is not offered: one of a kind is enough.
 */
export function nearestPickup(pickups, x, z, inv = null, reach = PICKUP_REACH) {
  let best = -1;
  let bestD = reach;
  for (let i = 0; i < pickups.length; i++) {
    const p = pickups[i];
    if (!p.live || (inv && inv.slots.includes(p.id))) continue;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * What a blow of `power` along (dx, dz) does to a loose prop of `mass` kg: the velocity it is given,
 * written to `out` ([x, y, z], m/s). A cone flies; a full crate is shoved and hops.
 */
export function looseKick(mass, power, dx, dz, out) {
  const p = Math.min(3.6, power);
  const light = Math.max(0.45, Math.min(1.25, Math.sqrt(4 / Math.max(0.5, mass))));
  const along = (2 + 1.9 * p) * light;
  out[0] = dx * along;
  out[1] = (1.4 + 0.75 * p) * light;
  out[2] = dz * along;
  return out;
}

// --- the slingshot --------------------------------------------------------------------------------

/**
 * How drawn the sling is after the button has been held `held` seconds, 0 (a tap: the least shot) .. 1.
 * It rises quickly at first and eases into the full draw (`full` seconds).
 */
export function chargeOf(held, ranged = WEAPONS.sling.ranged) {
  const k = Math.max(0, Math.min(1, (held - ranged.tap) / (ranged.full - ranged.tap)));
  return 1 - (1 - k) * (1 - k);
}

/** `on`: the attack button is down with a ranged weapon in hand, and has been for `t` seconds. */
export function createDraw() {
  return { on: false, t: 0 };
}

/** The button went down. Returns true if a draw began (false: one was under way already). */
export function startDraw(d) {
  if (d.on) return false;
  d.on = true;
  d.t = 0;
  return true;
}

export function stepDraw(d, dt) {
  if (d.on) d.t += dt;
}

/** The button was let go: the charge to loose with (0..1), or -1 if nothing was drawn. */
export function releaseDraw(d, ranged = WEAPONS.sling.ranged) {
  if (!d.on) return -1;
  d.on = false;
  return chargeOf(d.t, ranged);
}

/** Let it down without loosing (the aim was dropped, the weapon changed). True if something was drawn. */
export function cancelDraw(d) {
  const was = d.on;
  d.on = false;
  d.t = 0;
  return was;
}

/** How drawn it is right now, 0..1 (0 when nothing is). */
export function drawCharge(d, ranged = WEAPONS.sling.ranged) {
  return d.on ? chargeOf(d.t, ranged) : 0;
}

/** A shot at `charge` (0..1): { speed (m/s), power, reach (m of flat flight: its effective range) }. */
export function shotOf(charge, ranged = WEAPONS.sling.ranged, out = {}) {
  const c = Math.max(0, Math.min(1, charge));
  out.speed = ranged.speed[0] + (ranged.speed[1] - ranged.speed[0]) * c;
  out.power = ranged.power[0] + (ranged.power[1] - ranged.power[0]) * c;
  out.reach = out.speed * ranged.flat;
  return out;
}

/** The pull (m/s^2) and the drag (1/s) on a pellet that has flown `age` seconds: written to `out`. */
export function flightOf(age, ranged, out = {}) {
  const late = age >= ranged.flat;
  out.gravity = late ? ranged.gravity : ranged.flatGravity;
  out.drag = late ? ranged.lateDrag : ranged.drag;
  return out;
}

/** Velocity of a shot along `yaw` at `elevation` above level: written to `out` ([x, y, z]). */
export function launchVelocity(yaw, elevation, speed, out) {
  const flat = Math.cos(elevation) * speed;
  out[0] = Math.sin(yaw) * flat;
  out[1] = Math.sin(elevation) * speed;
  out[2] = Math.cos(yaw) * flat;
  return out;
}

const phase = {};

/**
 * A pellet stepped the way the engine steps it (stepProjectiles3D: every `dt` the pull, then the drag,
 * then the move), with the pull and the drag of `flightOf`. Launched at height 0 with `along` m/s level
 * and `vy` up, it is followed until it has gone `span` metres level (`span` null: never) or, coming
 * down, is `floor` or lower (`floor` null: never), or `life` seconds are up. Written to `out`:
 * { along, y (interpolated to where it stopped), time, reached: 'span' | 'floor' | null }.
 */
export function flyPellet(along, vy, ranged, { span = null, floor = null, dt = 1 / 60, life = 4 } = {}, out = {}) {
  let x = 0;
  let y = 0;
  let t = 0;
  out.reached = null;
  for (; t < life; t += dt) {
    flightOf(t, ranged, phase);
    vy -= phase.gravity * dt;
    const damp = 1 / (1 + phase.drag * dt);
    along *= damp;
    vy *= damp;
    const dx = along * dt;
    const dy = vy * dt;
    if (span !== null && x + dx >= span) {
      const f = (span - x) / dx;
      out.along = span;
      out.y = y + dy * f;
      out.time = t + dt * f;
      out.reached = 'span';
      return out;
    }
    if (floor !== null && dy < 0 && y >= floor && y + dy <= floor) {
      const f = (y - floor) / -dy;
      out.along = x + dx * f;
      out.y = floor;
      out.time = t + dt * f;
      out.reached = 'floor';
      return out;
    }
    x += dx;
    y += dy;
  }
  out.along = x;
  out.y = y;
  out.time = t;
  return out;
}

const flown = {};
const flyOptions = { span: null, floor: null, dt: 1 / 60, life: 4 };

/**
 * How far above (+) or below (-) `target` a pellet passes, launched from `origin` at `velocity`.
 * NaN if it never gets that far in `life` seconds; 0 for a target straight overhead or underfoot.
 */
export function passHeight(origin, velocity, target, ranged, dt = 1 / 60, life = 4) {
  const ux = target[0] - origin[0];
  const uz = target[2] - origin[2];
  const span = Math.hypot(ux, uz);
  if (span < 0.5) return 0;
  flyOptions.span = span;
  flyOptions.floor = null;
  flyOptions.dt = dt;
  flyOptions.life = life;
  flyPellet((velocity[0] * ux + velocity[2] * uz) / span, velocity[1], ranged, flyOptions, flown);
  return flown.reached ? origin[1] + flown.y - target[1] : NaN;
}

/** How far a level shot at `speed` has dropped below its line `range` metres out (m, positive), or NaN. */
export function dropAt(range, speed, ranged, dt = 1 / 60) {
  flyOptions.span = range;
  flyOptions.floor = null;
  flyOptions.dt = dt;
  flyOptions.life = 4;
  flyPellet(speed, 0, ranged, flyOptions, flown);
  return flown.reached ? -flown.y : NaN;
}

/** How far a shot at `elevation` carries before it comes down to `rise` metres above (+) the hand (m). */
export function carry(speed, elevation, ranged, rise = 0, dt = 1 / 60) {
  flyOptions.span = null;
  flyOptions.floor = rise;
  flyOptions.dt = dt;
  flyOptions.life = 6;
  flyPellet(Math.cos(elevation) * speed, Math.sin(elevation) * speed, ranged, flyOptions, flown);
  return flown.reached ? flown.along : 0;
}

/**
 * The launch from `origin` at `speed` whose flight passes through `target`: aimed straight at it, then
 * at a point raised by what that missed by, until it passes within half a centimetre. `lead` ([x, y, z],
 * m/s) is the target's own velocity: the launch is for where it will be. Written to `out`:
 * { velocity, time (s of flight), inReach }. Out of reach, `velocity` is the last try and `inReach` false.
 */
export function solveLaunch(origin, target, speed, ranged, out = { velocity: [0, 0, 0] }, lead = null, dt = 1 / 60) {
  const v = out.velocity;
  const at = [target[0], target[1], target[2]];
  if (lead) {
    const time = Math.hypot(at[0] - origin[0], at[1] - origin[1], at[2] - origin[2]) / speed;
    at[0] += lead[0] * time;
    at[1] += lead[1] * time;
    at[2] += lead[2] * time;
  }
  let aimY = at[1];
  let miss = NaN;
  out.inReach = false;
  out.time = 0;
  for (let k = 0; k < 10; k++) {
    const dx = at[0] - origin[0];
    const dy = aimY - origin[1];
    const dz = at[2] - origin[2];
    const d = Math.hypot(dx, dy, dz) || 1;
    v[0] = (dx / d) * speed;
    v[1] = (dy / d) * speed;
    v[2] = (dz / d) * speed;
    miss = passHeight(origin, v, at, ranged, dt);
    if (Number.isNaN(miss)) return out;
    out.time = Math.hypot(dx, dz) < 0.5 ? d / speed : flown.time;
    if (Math.abs(miss) < 0.005) break;
    // The steeper it has to leave, the less a raised mark gains: past this it is no flat shot any more.
    if (aimY - at[1] > 0.6 * Math.hypot(dx, dz) + 2) return out;
    aimY -= miss;
  }
  out.inReach = Math.abs(miss) < 0.03;
  return out;
}

/** A lob at a point out of reach never leaves steeper than this, unless the crosshair itself looks steeper. */
export const MAX_LOB = 50 * DEG;

/**
 * The elevation to loose at when the point aimed at is out of reach: the one that carries farthest to a
 * point `rise` metres above the hand (negative: below it), but never flatter than the crosshair looks
 * (`sightPitch`), so a shot at the sky still leaves along the crosshair.
 */
export function lobElevation(sightPitch, speed, ranged, rise) {
  let best = MAX_LOB;
  let far = 0;
  for (let e = 2 * DEG; e <= MAX_LOB + 1e-9; e += 2 * DEG) {
    const c = carry(speed, e, ranged, rise);
    if (c > far) {
      far = c;
      best = e;
    }
  }
  return Math.max(sightPitch, Math.min(MAX_LOB, best));
}

/**
 * What a shot from (x, z) along `yaw` is meant for: the index of the live target ({ x, z, r, live })
 * closest to dead ahead, among those within `range` metres and `cone` radians. -1: nothing; fire level.
 */
export function shotTarget(x, z, yaw, targets, range, cone) {
  let best = -1;
  let bestOff = cone;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.live) continue;
    const dx = t.x - x;
    const dz = t.z - z;
    const d = Math.hypot(dx, dz);
    if (d > range || d < 0.6) continue;
    let off = (Math.atan2(dx, dz) - yaw) % (Math.PI * 2);
    if (off > Math.PI) off -= Math.PI * 2;
    if (off < -Math.PI) off += Math.PI * 2;
    // Something wide and near subtends more than its centre says.
    off = Math.max(0, Math.abs(off) - Math.atan2(t.r, d));
    if (off <= bestOff) {
      bestOff = off;
      best = i;
    }
  }
  return best;
}

/** True if (x, z) is inside collider `c` ({ kind: 'circle', x, z, r } or { kind: 'box', x, z, hx, hz, yaw }). */
export function insideCollider(c, x, z) {
  const dx = x - c.x;
  const dz = z - c.z;
  if (c.kind === 'circle') return dx * dx + dz * dz <= c.r * c.r;
  const sin = Math.sin(c.yaw || 0);
  const cos = Math.cos(c.yaw || 0);
  return Math.abs(dx * cos - dz * sin) <= c.hx && Math.abs(dx * sin + dz * cos) <= c.hz;
}

/**
 * The first of `colliders` a pellet at (x, y, z) is inside of: one that stands higher than the pellet
 * flies (`deck` or `top` is the height of its upper face; with neither it is a wall of any height).
 */
export function solidAt(colliders, x, y, z) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if ((c.deck ?? c.top ?? Infinity) > y && !(c.bottom > y) && insideCollider(c, x, z)) return c;
  }
  return null;
}
