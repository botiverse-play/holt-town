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
      speed: 17, // m/s off the pouch
      gravity: 14, // the pellet's own, heavier than the world's so the arc shows at town distances
      elevation: 10 * DEG, // a shot at nothing in particular leaves at this angle
      range: 22, // it aims itself at a thing this near (m) ...
      cone: 14 * DEG, // ... and this close to dead ahead
      power: 1.3,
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

/** Velocity of a shot along `yaw` at `elevation` above level: written to `out` ([x, y, z]). */
export function launchVelocity(yaw, elevation, speed, out) {
  const flat = Math.cos(elevation) * speed;
  out[0] = Math.sin(yaw) * flat;
  out[1] = Math.sin(elevation) * speed;
  out[2] = Math.cos(yaw) * flat;
  return out;
}

/** How far such a shot carries over level ground from `height` above it (m): what "falling arc" comes to. */
export function carry(speed, elevation, gravity, height) {
  const vy = Math.sin(elevation) * speed;
  const t = (vy + Math.sqrt(vy * vy + 2 * gravity * Math.max(0, height))) / gravity;
  return Math.cos(elevation) * speed * t;
}

/**
 * How far above (+) or below (-) `target` a pellet passes, launched from `origin` at `velocity` and stepped
 * the way the engine steps it (stepProjectiles3D: every `dt` the pull, then the drag, then the move). A
 * launch solved in closed form knows neither the drag nor the step, and comes down short by this much.
 * NaN if the pellet never gets that far in `life` seconds; 0 for a target straight overhead or underfoot.
 */
export function passHeight(origin, velocity, target, gravity, drag, dt = 1 / 60, life = 4) {
  const ux = target[0] - origin[0];
  const uz = target[2] - origin[2];
  const span = Math.hypot(ux, uz);
  if (span < 0.5) return 0;
  let vx = velocity[0];
  let vy = velocity[1];
  let vz = velocity[2];
  let along = 0;
  let y = origin[1];
  const damp = 1 / (1 + drag * dt);
  for (let t = 0; t < life; t += dt) {
    vy -= gravity * dt;
    vx *= damp;
    vy *= damp;
    vz *= damp;
    const step = ((vx * ux + vz * uz) / span) * dt;
    if (along + step >= span) return y + vy * dt * ((span - along) / step) - target[1];
    along += step;
    y += vy * dt;
  }
  return NaN;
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
    if ((c.deck ?? c.top ?? Infinity) > y && insideCollider(c, x, z)) return c;
  }
  return null;
}
