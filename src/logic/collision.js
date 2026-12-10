// Pure 2D (XZ plane) collision helpers. No engine imports: unit-tested with `node --test`.
//
// Collider shapes:
//   { kind: 'box', x, z, hx, hz, yaw }   oriented box, half extents hx/hz, yaw in radians about +Y
//   { kind: 'circle', x, z, r }

/** Rotate a local XZ offset by yaw (same convention as the world: +yaw turns +Z toward +X). */
export function rotateXZ(lx, lz, yaw) {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return [lx * c + lz * s, -lx * s + lz * c];
}

/** Push a circle (x, z, r) out of one collider. Returns [x, z, hit]. */
export function pushOut(x, z, r, col) {
  if (col.kind === 'circle') {
    const dx = x - col.x;
    const dz = z - col.z;
    const min = r + col.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) return [x, z, false];
    const d = Math.sqrt(d2);
    if (d < 1e-6) return [col.x + min, z, true];
    return [col.x + (dx / d) * min, col.z + (dz / d) * min, true];
  }
  // Oriented box: work in the box's local frame.
  const yaw = col.yaw || 0;
  const [lx, lz] = rotateXZ(x - col.x, z - col.z, -yaw);
  const cx = Math.max(-col.hx, Math.min(col.hx, lx));
  const cz = Math.max(-col.hz, Math.min(col.hz, lz));
  let dx = lx - cx;
  let dz = lz - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return [x, z, false];
  let nx;
  let nz;
  if (d2 > 1e-10) {
    // Centre is outside the box: push along the closest-point normal.
    const d = Math.sqrt(d2);
    nx = cx + (dx / d) * r;
    nz = cz + (dz / d) * r;
  } else {
    // Centre is inside the box: leave through the nearest face.
    const px = col.hx - Math.abs(lx);
    const pz = col.hz - Math.abs(lz);
    if (px < pz) {
      nx = (lx < 0 ? -1 : 1) * (col.hx + r);
      nz = lz;
    } else {
      nx = lx;
      nz = (lz < 0 ? -1 : 1) * (col.hz + r);
    }
  }
  const [wx, wz] = rotateXZ(nx, nz, yaw);
  return [col.x + wx, col.z + wz, true];
}

/** Conservative bounding radius of a collider (for the broad phase). */
export function boundingRadius(col) {
  return col.kind === 'circle' ? col.r : Math.hypot(col.hx, col.hz);
}

/**
 * Uniform-grid broad phase over static colliders.
 * `world.resolve(x, z, r)` returns the corrected [x, z, hitCount].
 */
export function createCollisionWorld(colliders, cellSize = 8) {
  const cells = new Map();
  const key = (cx, cz) => cx * 73856093 + cz * 19349663;
  colliders.forEach((col, index) => {
    const br = boundingRadius(col);
    const x0 = Math.floor((col.x - br) / cellSize);
    const x1 = Math.floor((col.x + br) / cellSize);
    const z0 = Math.floor((col.z - br) / cellSize);
    const z1 = Math.floor((col.z + br) / cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const k = key(cx, cz);
        let bucket = cells.get(k);
        if (!bucket) cells.set(k, (bucket = []));
        bucket.push(index);
      }
    }
  });

  function query(x, z, r) {
    const out = new Set();
    const x0 = Math.floor((x - r) / cellSize);
    const x1 = Math.floor((x + r) / cellSize);
    const z0 = Math.floor((z - r) / cellSize);
    const z1 = Math.floor((z + r) / cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const bucket = cells.get(key(cx, cz));
        if (bucket) for (const i of bucket) out.add(i);
      }
    }
    return [...out].sort((a, b) => a - b).map((i) => colliders[i]);
  }

  function resolve(x, z, r) {
    let hits = 0;
    // A few relaxation passes so corners between two colliders settle.
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const col of query(x, z, r)) {
        const res = pushOut(x, z, r, col);
        if (res[2]) {
          x = res[0];
          z = res[1];
          hits++;
          moved = true;
        }
      }
      if (!moved) break;
    }
    return [x, z, hits];
  }

  function blocked(x, z, r) {
    for (const col of query(x, z, r)) {
      if (pushOut(x, z, r, col)[2]) return true;
    }
    return false;
  }

  return { colliders, query, resolve, blocked };
}

/** Keep a point inside an axis-aligned rectangle centred on the origin. */
export function clampToBounds(x, z, halfX, halfZ) {
  return [Math.max(-halfX, Math.min(halfX, x)), Math.max(-halfZ, Math.min(halfZ, z))];
}
