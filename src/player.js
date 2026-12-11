// The player: the hero character on foot, seated on the bicycle, or showing a combat move.
import { HERO_ASSET, createHero, startHeroClip, stopHeroClip, updateHero } from './hero.js';
import { createAction, pressAction, tickAction } from './logic/action.js';
import { FOOT, JUMP_SPEED, crouchOf, createFootBody, resetFootBody, sprintOf, stepFoot } from './logic/foot.js';
import { angleDelta, turnToward } from './logic/input.js';
import { constrainToWalkable, standHeight } from './logic/layout.js';

export async function createPlayer(scene, spawn) {
  const res = await fetch(new URL(`../${HERO_ASSET}`, import.meta.url));
  if (!res.ok) throw new Error(`could not load ${HERO_ASSET}: HTTP ${res.status}`);
  let player = null;
  // The feet find their footholds on whatever the body stands on: a deck or a crate top, else the terrain.
  const groundAt = (x, z) => (player && player.on ? player.floor : standHeight(x, z));
  const hero = await createHero(scene, new Uint8Array(await res.arrayBuffer()), { groundAt });
  player = {
    // The body on foot (position, velocity, grounded, ...): see src/logic/foot.js.
    ...createFootBody(spawn.x, standHeight(spawn.x, spawn.z), spawn.z),
    hero,
    action: createAction(hero.clips.length),
    yaw: spawn.yaw,
    speed: 0,
    // What the last on-foot step covered; the legs are driven from this, not from the stick.
    moved: { distance: 0, dx: 0, dz: 0, turn: 0 },
    wantsMove: false,
    // An attack in progress (see src/combat.js): the body is rooted but for a short drive forward.
    strike: { active: false, lunge: 0, move: { x: 0, z: 0 } },
  };
  posePlayer(player, 0, null);
  return player;
}

/**
 * Walk, sprint, jump. `input` is { move: world-space XZ vector with length <= 1, sprint, jump (pressed this frame),
 * face: a yaw the body keeps turned to whichever way it walks (aiming), or undefined to face where it goes };
 * `near(x, z)` returns the colliders around a point: the static ones and whatever is parked or driving there.
 */
export function stepPlayerOnFoot(player, dt, input, near) {
  if (player.strike.active) {
    // Committed to a blow: no steering, no sprint, no jump, only the lunge along the way it faces.
    const k = player.grounded ? player.strike.lunge : 0;
    player.strike.move.x = Math.sin(player.yaw) * k;
    player.strike.move.z = Math.cos(player.yaw) * k;
    input = { move: player.strike.move, sprint: false, jump: false, face: input.face };
  }
  const { move } = input;
  const prevYaw = player.yaw;
  const out = stepFoot(player, dt, input, { near, groundAt: standHeight, constrain: constrainToWalkable });
  player.wantsMove = !player.strike.active && Math.hypot(move.x, move.z) > 0.05;
  if (input.face !== undefined) {
    // Aiming: the body follows the line of sight, and the legs strafe under it.
    player.yaw = turnToward(player.yaw, input.face, dt * 14);
  } else if (player.wantsMove) {
    // Face where we are going (more slowly in the air).
    player.yaw = turnToward(player.yaw, Math.atan2(move.x, move.z), dt * (player.grounded ? 11 : 5));
  }
  // Stride from the distance actually covered, so pushing into a wall does not moon-walk.
  const m = player.moved;
  m.dx = out.dx;
  m.dz = out.dz;
  m.distance = Math.hypot(m.dx, m.dz);
  m.turn = angleDelta(prevYaw, player.yaw);
  player.speed = dt > 0 ? m.distance / dt : 0;
  return out;
}

/** True while the player is on foot and pushing the pace past a jog (the camera pulls back for it). */
export function playerSprinting(player) {
  return sprintOf(player) > 0.3 && player.speed > FOOT.walkSpeed * 0.8;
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

/** Put the player down at rest at (x, z), on the ground or at height `y` (a deck, a roof). */
export function placePlayer(player, x, z, yaw, y = standHeight(x, z)) {
  resetFootBody(player, x, y, z);
  player.on = y > standHeight(x, z) + 0.01 ? {} : null; // until the next step finds what is really underfoot
  player.yaw = yaw;
  player.moved = { distance: 0, dx: 0, dz: 0, turn: 0 };
}

/** The action key: show the next combat move. Returns true if one started. */
export function playerShowMove(player, riding) {
  const index = pressAction(
    player.action,
    { onFoot: !riding, moving: player.wantsMove || !player.grounded || player.windup > 0 || player.strike.active },
    player.hero.clips.map((c) => c.duration),
  );
  return index >= 0 && startHeroClip(player.hero, index);
}

/**
 * Begin a blow: play clip `index` from `at` seconds at `speed`, facing `yaw`. Whatever move was being
 * shown is dropped. `endPlayerStrike` hands the body back to walking.
 */
export function startPlayerStrike(player, index, at, speed, yaw) {
  player.action.playing = -1;
  player.strike.active = true;
  player.yaw = yaw;
  return startHeroClip(player.hero, index, { at, speed, blend: 0.07 });
}

export function endPlayerStrike(player) {
  if (!player.strike.active) return;
  player.strike.active = false;
  player.strike.lunge = 0;
  stopHeroClip(player.hero);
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
  const busy = player.wantsMove || !player.grounded || player.windup > 0 || player.strike.active;
  if (tickAction(action, dt, { onFoot: !bike && !hidden, moving: busy })) stopHeroClip(hero);
  if (hidden) return; // inside a car or the helicopter: nothing to pose
  if (bike) {
    updateHero(hero, dt, { mode: 'bike', bike });
  } else {
    updateHero(hero, dt, {
      mode: action.playing >= 0 || (player.strike.active && player.grounded) ? 'clip' : player.grounded ? 'foot' : 'air',
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      ...player.moved,
      sprint: sprintOf(player),
      crouch: crouchOf(player),
      rise: player.vy / JUMP_SPEED,
      clearance: player.y - player.floor,
    });
  }
}
