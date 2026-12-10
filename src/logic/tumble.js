// A tumbling box and the ground: how high its centre has to be at a given orientation, and the
// orientation it ends up in when it has fallen over. Pure; quaternions are [x, y, z, w].

/** World-up component of each of the box's own axes: the second row of its rotation matrix. */
function upRow(q, out) {
  const [x, y, z, w] = q;
  out[0] = 2 * (x * y + w * z);
  out[1] = 1 - 2 * (x * x + z * z);
  out[2] = 2 * (y * z - w * x);
  return out;
}
const ROW = [0, 0, 0];

/** Height of the centre of a box with half extents `half` above the plane it rests a corner, edge or face on. */
export function boxHalfHeight(q, half) {
  upRow(q, ROW);
  return Math.abs(ROW[0]) * half[0] + Math.abs(ROW[1]) * half[1] + Math.abs(ROW[2]) * half[2];
}

/**
 * Turn `q` a fraction `amount` (0..1) of the way toward lying flat: the box's thinnest axis ends up
 * vertical (whichever way round is nearer), by the shortest turn. Writes the result into `out` and
 * returns the angle (rad) that was still left before this call.
 */
export function layFlat(q, half, amount, out = [0, 0, 0, 1]) {
  const thin = half[0] <= half[1] && half[0] <= half[2] ? 0 : half[1] <= half[2] ? 1 : 2;
  // The thin axis in world space is column `thin` of the rotation matrix.
  const [x, y, z, w] = q;
  let ax;
  let ay;
  let az;
  if (thin === 0) {
    ax = 1 - 2 * (y * y + z * z);
    ay = 2 * (x * y + w * z);
    az = 2 * (x * z - w * y);
  } else if (thin === 1) {
    ax = 2 * (x * y - w * z);
    ay = 1 - 2 * (x * x + z * z);
    az = 2 * (y * z + w * x);
  } else {
    ax = 2 * (x * z + w * y);
    ay = 2 * (y * z - w * x);
    az = 1 - 2 * (x * x + y * y);
  }
  const up = ay >= 0 ? 1 : -1;
  // Rotation taking (ax, ay, az) to (0, up, 0): axis = a x target, angle = acos(a . target).
  let rx = -az * up;
  let rz = ax * up;
  const sin = Math.hypot(rx, rz);
  const angle = Math.atan2(sin, ay * up);
  if (sin < 1e-6 || amount <= 0) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    out[3] = w;
    return angle;
  }
  rx /= sin;
  rz /= sin;
  const h = (angle * Math.min(1, amount)) / 2;
  const s = Math.sin(h);
  const dx = rx * s;
  const dz = rz * s;
  const dw = Math.cos(h);
  // out = d * q, with d = (dx, 0, dz, dw)
  const ox = dw * x + dx * w - dz * y;
  const oy = dw * y + dz * x - dx * z;
  const oz = dw * z + dz * w + dx * y;
  const ow = dw * w - dx * x - dz * z;
  const n = Math.hypot(ox, oy, oz, ow) || 1;
  out[0] = ox / n;
  out[1] = oy / n;
  out[2] = oz / n;
  out[3] = ow / n;
  return angle;
}

/** Turn `q` by `angle` (rad) about the horizontal world axis (ax, 0, az), a unit vector. Writes `out`. */
export function rollAbout(q, ax, az, angle, out = [0, 0, 0, 1]) {
  const [x, y, z, w] = q;
  const s = Math.sin(angle / 2);
  const dx = ax * s;
  const dz = az * s;
  const dw = Math.cos(angle / 2);
  const ox = dw * x + dx * w - dz * y;
  const oy = dw * y + dz * x - dx * z;
  const oz = dw * z + dz * w + dx * y;
  const ow = dw * w - dx * x - dz * z;
  const n = Math.hypot(ox, oy, oz, ow) || 1;
  out[0] = ox / n;
  out[1] = oy / n;
  out[2] = oz / n;
  out[3] = ow / n;
  return out;
}

/** out = a * b (apply b, then a). */
export function mulQuat(a, b, out = [0, 0, 0, 1]) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}
