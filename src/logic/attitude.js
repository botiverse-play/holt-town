// Body attitude for vehicles. Pure.

/**
 * Quaternion [x, y, z, w] for yaw about +Y, then nose-down pitch about the body's own +X,
 * then right-side-down roll about the body's own +Z (forward is +Z at yaw 0, right is -X).
 */
export function yawPitchRollQuat(yaw, pitch = 0, roll = 0) {
  const sy = Math.sin(yaw / 2);
  const cy = Math.cos(yaw / 2);
  const sp = Math.sin(pitch / 2);
  const cp = Math.cos(pitch / 2);
  const sr = Math.sin(roll / 2);
  const cr = Math.cos(roll / 2);
  // q = qYaw * qPitch * qRoll
  const x1 = sp * cr;
  const y1 = -sp * sr;
  const z1 = cp * sr;
  const w1 = cp * cr;
  return [cy * x1 + sy * z1, cy * y1 + sy * w1, cy * z1 - sy * x1, cy * w1 - sy * y1];
}

/** Rotate a vector by a quaternion [x, y, z, w]. */
export function rotateByQuat([qx, qy, qz, qw], [vx, vy, vz]) {
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)];
}

/**
 * Pitch and roll (same signs as above) that lay a wheeled body on sloping ground.
 * `heightAt(x, z)` is the ground; the body sits at (x, z) heading `yaw`.
 */
export function slopeAttitude(heightAt, x, z, yaw, wheelbase, track) {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const hl = wheelbase / 2;
  const ht = track / 2;
  const front = heightAt(x + fx * hl, z + fz * hl);
  const rear = heightAt(x - fx * hl, z - fz * hl);
  // Left of a +Z-facing body is +X.
  const left = heightAt(x + fz * ht, z - fx * ht);
  const right = heightAt(x - fz * ht, z + fx * ht);
  return {
    y: (front + rear + left + right) / 4,
    pitch: -Math.atan2(front - rear, wheelbase),
    roll: Math.atan2(left - right, track),
  };
}
