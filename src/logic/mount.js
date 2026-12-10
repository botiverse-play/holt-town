// One state machine for everything the player can operate: the bicycle, the cars, the helicopter.
// Pure logic.
//
// A "thing" is a snapshot the caller builds each frame:
//   { id, kind: 'bike' | 'car' | 'heli', x, z, yaw, speed, range?, grounded?, landable?, wrecked? }
// `speed` is its ground speed (m/s). `grounded` / `landable` only matter for aircraft. A `wrecked`
// thing cannot be got into.
// Every function that takes `things` accepts one thing or a list.

export const MOUNT_RANGE = 2.2;

/** How close the player has to stand, and how slow the thing has to be to step out, per kind. */
export const KINDS = {
  bike: { range: MOUNT_RANGE, leaveSpeed: 3.5 },
  car: { range: 3.2, leaveSpeed: 2 },
  heli: { range: 4.6, leaveSpeed: 0.6 },
};

export function createMountState() {
  return { mode: 'foot', id: null, cooldown: 0 };
}

export function distanceXZ(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function listOf(things, speed) {
  if (Array.isArray(things)) return things;
  // A single thing with its speed passed separately (the original bicycle-only call).
  return [{ id: 'bike', kind: 'bike', ...things, speed: things.speed ?? speed ?? 0 }];
}

const kindOf = (thing) => thing.kind || 'bike';
const rangeOf = (thing) => thing.range ?? KINDS[kindOf(thing)].range;

/** The thing being operated, or null on foot. */
export function currentThing(state, things, speed) {
  if (state.mode === 'foot') return null;
  const list = listOf(things, speed);
  return list.find((t) => t.id === state.id) || list.find((t) => kindOf(t) === state.mode) || null;
}

/** The nearest thing within its own range of the player, or null. */
export function nearestThing(player, things, speed) {
  let best = null;
  let bestD = Infinity;
  for (const t of listOf(things, speed)) {
    const d = distanceXZ(player, t);
    if (!t.wrecked && d <= rangeOf(t) && d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

/**
 * Why the player cannot step out of `thing` right now: 'fast' | 'airborne' | 'no-landing' | null.
 * A bicycle may be left at a jog, a car when nearly stopped, a helicopter only landed and at rest.
 */
export function leaveBlock(thing) {
  const kind = kindOf(thing);
  if (kind === 'heli') {
    if (!thing.grounded) return 'airborne';
    if (!thing.landable) return 'no-landing';
  }
  return Math.abs(thing.speed || 0) < KINDS[kind].leaveSpeed ? null : 'fast';
}

/**
 * What the mount button would do right now, and to what:
 * { action: 'mount' | 'dismount', thing } or null.
 */
export function availableTarget(state, player, things, speed) {
  if (state.cooldown > 0) return null;
  if (state.mode !== 'foot') {
    const thing = currentThing(state, things, speed);
    return thing && !leaveBlock(thing) ? { action: 'dismount', thing } : null;
  }
  const thing = nearestThing(player, things, speed);
  return thing ? { action: 'mount', thing } : null;
}

/** What the mount button would do right now: 'mount' | 'dismount' | null. */
export function availableAction(state, player, things, speed) {
  const target = availableTarget(state, player, things, speed);
  return target ? target.action : null;
}

/** Advance timers. */
export function tickMount(state, dt) {
  state.cooldown = Math.max(0, state.cooldown - dt);
  return state;
}

/**
 * Apply the mount button. Returns the transition that happened ('mount' | 'dismount' | null);
 * afterwards `state.mode` is 'foot' or the kind being operated and `state.id` names the thing.
 */
export function pressMount(state, player, things, speed) {
  const target = availableTarget(state, player, things, speed);
  if (!target) return null;
  if (target.action === 'mount') {
    state.mode = kindOf(target.thing);
    state.id = target.thing.id ?? null;
  } else {
    state.mode = 'foot';
    state.id = null;
  }
  state.cooldown = 0.4;
  return target.action;
}

/**
 * Put the player out without asking (the vehicle was wrecked under them): whatever the speed, and
 * with a longer pause before the button works again. Returns true if the player was in something.
 */
export function forceDismount(state) {
  if (state.mode === 'foot') return false;
  state.mode = 'foot';
  state.id = null;
  state.cooldown = 0.8;
  return true;
}

/** Pick a free spot beside a thing to step off to (left first, then right, then behind, then ahead). */
export function dismountSpot(bike, isFree, side = 0.9) {
  const fx = Math.sin(bike.yaw);
  const fz = Math.cos(bike.yaw);
  const candidates = [
    [bike.x + fz * side, bike.z - fx * side],
    [bike.x - fz * side, bike.z + fx * side],
    [bike.x - fx * side * 1.4, bike.z - fz * side * 1.4],
    [bike.x + fx * side * 1.4, bike.z + fz * side * 1.4],
  ];
  for (const [x, z] of candidates) {
    if (!isFree || isFree(x, z)) return { x, z };
  }
  return { x: candidates[0][0], z: candidates[0][1] };
}

/**
 * Step-off spot for anything: the usual sides at the first distance, then rings of eight directions
 * further and further out (a helicopter on a rooftop pad puts its pilot on the street beside the building).
 * Returns { x, z } or null when nothing is free.
 */
export function exitSpot(thing, isFree, distances = [0.9]) {
  for (const d of distances) {
    const near = dismountSpot(thing, isFree, d);
    if (isFree(near.x, near.z)) return near;
    for (let i = 0; i < 8; i++) {
      const a = thing.yaw + Math.PI / 2 + (i * Math.PI) / 4;
      const x = thing.x + Math.sin(a) * d;
      const z = thing.z + Math.cos(a) * d;
      if (isFree(x, z)) return { x, z };
    }
  }
  return null;
}
