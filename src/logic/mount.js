// Mount / dismount state machine for the bicycle. Pure logic.

export const MOUNT_RANGE = 2.2;

export function createMountState() {
  return { mode: 'foot', cooldown: 0 };
}

export function distanceXZ(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** What the mount button would do right now: 'mount' | 'dismount' | null. */
export function availableAction(state, player, bike, bikeSpeed = 0) {
  if (state.cooldown > 0) return null;
  if (state.mode === 'bike') return Math.abs(bikeSpeed) < 3.5 ? 'dismount' : null;
  return distanceXZ(player, bike) <= MOUNT_RANGE ? 'mount' : null;
}

/** Advance timers. */
export function tickMount(state, dt) {
  state.cooldown = Math.max(0, state.cooldown - dt);
  return state;
}

/**
 * Apply the mount button. Returns the transition that happened ('mount' | 'dismount' | null).
 * `isFree(x, z)` lets the caller veto a dismount spot inside a building.
 */
export function pressMount(state, player, bike, bikeSpeed = 0) {
  const action = availableAction(state, player, bike, bikeSpeed);
  if (!action) return null;
  state.mode = action === 'mount' ? 'bike' : 'foot';
  state.cooldown = 0.4;
  return action;
}

/** Pick a free spot beside the bike to step off to (left first, then right, then behind). */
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
