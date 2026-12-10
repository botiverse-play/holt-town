// The player: the hero character on foot, seated on the bicycle, or showing a combat move.
import { HERO_ASSET, createHero, startHeroClip, stopHeroClip, updateHero } from './hero.js';
import { createAction, pressAction, tickAction } from './logic/action.js';
import { GAIT } from './logic/gait.js';
import { angleDelta, turnToward } from './logic/input.js';
import { constrainToWalkable, standHeight } from './logic/layout.js';

// Top speed is what the hero's short legs can cover without sliding (see src/logic/gait.js).
export const WALK_SPEED = GAIT.topSpeed;
const RADIUS = 0.36;

export async function createPlayer(scene, spawn) {
  const res = await fetch(new URL(`../${HERO_ASSET}`, import.meta.url));
  if (!res.ok) throw new Error(`could not load ${HERO_ASSET}: HTTP ${res.status}`);
  const hero = await createHero(scene, new Uint8Array(await res.arrayBuffer()), { groundAt: standHeight });
  const player = {
    hero,
    action: createAction(hero.clips.length),
    x: spawn.x,
    y: standHeight(spawn.x, spawn.z),
    z: spawn.z,
    yaw: spawn.yaw,
    speed: 0,
    // What the last on-foot step covered; the legs are driven from this, not from the stick.
    moved: { distance: 0, dx: 0, dz: 0, turn: 0 },
    wantsMove: false,
  };
  posePlayer(player, 0, null);
  return player;
}

/** Walk: `move` is a world-space XZ vector with length <= 1. */
export function stepPlayerOnFoot(player, dt, move, collision, dynamicBlockers) {
  const amount = Math.min(1, Math.hypot(move.x, move.z));
  const prev = { x: player.x, z: player.z, yaw: player.yaw };
  let x = player.x + move.x * WALK_SPEED * dt;
  let z = player.z + move.z * WALK_SPEED * dt;
  [x, z] = collision.resolve(x, z, RADIUS);
  for (const b of dynamicBlockers) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < b.r + RADIUS && d > 1e-4) {
      x = b.x + ((x - b.x) / d) * (b.r + RADIUS);
      z = b.z + ((z - b.z) / d) * (b.r + RADIUS);
    }
  }
  [x, z] = constrainToWalkable(x, z, prev);
  player.x = x;
  player.z = z;
  const groundY = standHeight(x, z);
  player.y += (groundY - player.y) * Math.min(1, dt * 14);
  player.wantsMove = amount > 0.05;
  if (player.wantsMove) {
    // Face where we are going.
    player.yaw = turnToward(player.yaw, Math.atan2(move.x, move.z), dt * 11);
  }
  // Stride from the distance actually covered, so pushing into a wall does not moon-walk.
  const m = player.moved;
  m.dx = x - prev.x;
  m.dz = z - prev.z;
  m.distance = Math.hypot(m.dx, m.dz);
  m.turn = angleDelta(prev.yaw, player.yaw);
  player.speed = dt > 0 ? m.distance / dt : 0;
}

/** Ride: the bike owns the motion. */
export function stepPlayerRiding(player, bike) {
  stepPlayerAboard(player, bike.state, Math.abs(bike.state.forwardSpeed));
}

/** Inside a vehicle: it owns the motion. `state` is the engine sim state ({ x, y, z, yawRad }). */
export function stepPlayerAboard(player, state, speed) {
  player.x = state.x;
  player.z = state.z;
  player.y = state.y;
  player.yaw = state.yawRad;
  player.speed = speed;
  player.wantsMove = true;
}

/** Hide the character while it sits inside a closed vehicle, show it again when it steps out. */
export function setPlayerVisible(player, visible) {
  if (player.hero.anchor.isActive !== visible) player.hero.anchor.isActive = visible;
}

/** Step off the bike at (x, z). */
export function placePlayer(player, x, z, yaw) {
  player.x = x;
  player.z = z;
  player.y = standHeight(x, z);
  player.yaw = yaw;
  player.moved = { distance: 0, dx: 0, dz: 0, turn: 0 };
}

/** The action key: show the next combat move. Returns true if one started. */
export function playerShowMove(player, riding) {
  const index = pressAction(
    player.action,
    { onFoot: !riding, moving: player.wantsMove },
    player.hero.clips.map((c) => c.duration),
  );
  return index >= 0 && startHeroClip(player.hero, index);
}

/** True while the action key would do something. */
export function playerCanShowMove(player, riding) {
  return !riding && player.hero.clips.length > 0;
}

/**
 * Pose the character for this frame; call after `engine.update(dt)`. `bike` is the bicycle while riding, else null;
 * `hidden` is true while the character is out of sight inside a vehicle.
 */
export function posePlayer(player, dt, bike, hidden = false) {
  const { hero, action } = player;
  if (tickAction(action, dt, { onFoot: !bike && !hidden, moving: player.wantsMove })) stopHeroClip(hero);
  if (hidden) return; // inside a car or the helicopter: nothing to pose
  if (bike) {
    updateHero(hero, dt, { mode: 'bike', bike });
  } else {
    updateHero(hero, dt, {
      mode: action.playing >= 0 ? 'clip' : 'foot',
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      ...player.moved,
    });
  }
}
