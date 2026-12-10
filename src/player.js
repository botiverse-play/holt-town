// The player: a chibi on foot, or seated on the bicycle.
import { PLAYER_LOOK, animateChibi, buildChibi, poseCycling } from './character.js';
import { turnToward } from './logic/input.js';
import { constrainToWalkable, standHeight } from './logic/layout.js';

export const WALK_SPEED = 4.4;
const RADIUS = 0.36;

export function createPlayer(scene, spawn) {
  const chibi = buildChibi(scene, 'Player', PLAYER_LOOK, { faceSize: 256 });
  const player = { chibi, x: spawn.x, y: 0, z: spawn.z, yaw: spawn.yaw, speed: 0 };
  player.y = standHeight(player.x, player.z);
  writePose(player);
  return player;
}

function writePose(player) {
  player.chibi.root.transform.setPosition(player.x, player.y, player.z);
  player.chibi.root.transform.setRotationEuler(0, player.yaw, 0);
}

/** Walk: `move` is a world-space XZ vector with length <= 1. */
export function stepPlayerOnFoot(player, dt, move, collision, dynamicBlockers) {
  const amount = Math.min(1, Math.hypot(move.x, move.z));
  const prev = { x: player.x, z: player.z };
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
  const moved = Math.hypot(x - prev.x, z - prev.z);
  player.x = x;
  player.z = z;
  const groundY = standHeight(x, z);
  player.y += (groundY - player.y) * Math.min(1, dt * 14);
  if (amount > 0.05) {
    // Face where we are going.
    player.yaw = turnToward(player.yaw, Math.atan2(move.x, move.z), dt * 11);
  }
  // Animate from the distance actually covered, so pushing into a wall does not moon-walk.
  player.speed = dt > 0 ? moved / dt : 0;
  animateChibi(player.chibi, dt, player.speed);
  writePose(player);
}

/** Ride: the bike owns the motion, the player is posed on the saddle. */
export function stepPlayerRiding(player, dt, bike, pose) {
  player.x = bike.state.x;
  player.z = bike.state.z;
  player.y = bike.state.y;
  player.yaw = bike.state.yawRad;
  player.speed = Math.abs(bike.state.forwardSpeed);
  poseCycling(player.chibi, dt, bike.crankAngle, Math.min(1, player.speed / 8));
  const t = player.chibi.root.transform;
  t.setPosition(pose.x, pose.y, pose.z);
  t.setRotationQuaternion(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
}

/** Step off the bike at (x, z). */
export function placePlayer(player, x, z, yaw) {
  player.x = x;
  player.z = z;
  player.y = standHeight(x, z);
  player.yaw = yaw;
  writePose(player);
}
