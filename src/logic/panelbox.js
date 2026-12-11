// A rounded box whose faces are divided into small panels, so it can be dented anywhere: the engine's
// own box has vertices only along its edges. Pure: returns plain typed arrays in the engine's geometry
// layout (8 floats a vertex: position, normal, uv; triangles wound counter-clockwise seen from outside).

/** Grid lines along one axis of half length `half`: two inside the rounded edge at each end, `cell` apart between. */
function lines(half, radius, cell) {
  const inner = half - radius;
  const out = [-half, -half + radius * 0.29, -inner];
  const n = Math.max(1, Math.round((inner * 2) / cell));
  for (let i = 1; i < n; i++) out.push(-inner + (i * inner * 2) / n);
  out.push(inner, half - radius * 0.29, half);
  return out;
}

/**
 * Box of size (width, height, depth) centred on the origin, edges rounded with `radius`, faces cut
 * into panels of about `cell` metres. Vertices are shared between faces, so the surface is closed.
 */
export function createPanelBox(width, height, depth, radius = 0.1, cell = 0.3) {
  const half = [width / 2, height / 2, depth / 2];
  const r = Math.min(radius, half[0] * 0.9, half[1] * 0.9, half[2] * 0.9);
  const grid = [lines(half[0], r, cell), lines(half[1], r, cell), lines(half[2], r, cell)];
  const positions = [];
  const normals = [];
  const index = new Map();

  /** Vertex at grid point (a, b) of the face whose axis `axis` is fixed at `sign`: pulled onto the rounded surface. */
  function vertex(axis, sign, u, v, a, b) {
    const p = [0, 0, 0];
    p[axis] = sign * half[axis];
    p[u] = grid[u][a];
    p[v] = grid[v][b];
    const core = p.map((c, i) => Math.max(-(half[i] - r), Math.min(half[i] - r, c)));
    const off = p.map((c, i) => c - core[i]);
    const len = Math.hypot(off[0], off[1], off[2]) || 1;
    const n = off.map((c) => c / len);
    const q = core.map((c, i) => c + n[i] * r);
    const key = q.map((c) => Math.round(c * 1e4)).join(',');
    let id = index.get(key);
    if (id === undefined) {
      id = positions.length / 3;
      index.set(key, id);
      positions.push(q[0], q[1], q[2]);
      normals.push(n[0], n[1], n[2]);
    }
    return id;
  }

  const tris = [];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    for (const sign of [-1, 1]) {
      for (let a = 0; a + 1 < grid[u].length; a++) {
        for (let b = 0; b + 1 < grid[v].length; b++) {
          const p00 = vertex(axis, sign, u, v, a, b);
          const p10 = vertex(axis, sign, u, v, a + 1, b);
          const p11 = vertex(axis, sign, u, v, a + 1, b + 1);
          const p01 = vertex(axis, sign, u, v, a, b + 1);
          // (u, v, axis) is a right-handed frame: u x v points along +axis.
          const quad = sign > 0 ? [p00, p10, p11, p00, p11, p01] : [p00, p11, p10, p00, p01, p11];
          for (let t = 0; t < 6; t += 3) {
            // Panels in the rounded corners can collapse to a line: leave those out.
            if (quad[t] !== quad[t + 1] && quad[t + 1] !== quad[t + 2] && quad[t] !== quad[t + 2]) tris.push(quad[t], quad[t + 1], quad[t + 2]);
          }
        }
      }
    }
  }

  const count = positions.length / 3;
  const vertices = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) {
    vertices[i * 8] = positions[i * 3];
    vertices[i * 8 + 1] = positions[i * 3 + 1];
    vertices[i * 8 + 2] = positions[i * 3 + 2];
    vertices[i * 8 + 3] = normals[i * 3];
    vertices[i * 8 + 4] = normals[i * 3 + 1];
    vertices[i * 8 + 5] = normals[i * 3 + 2];
    vertices[i * 8 + 6] = positions[i * 3] / width + 0.5;
    vertices[i * 8 + 7] = positions[i * 3 + 2] / depth + 0.5;
  }
  return { vertices, indices: new Uint32Array(tris), version: 1 };
}

/** Signed volume of a closed triangle mesh in that layout: positive when the triangles face outward. */
export function meshVolume(geometry) {
  const { vertices: v, indices: ix } = geometry;
  let six = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 8;
    const b = ix[t + 1] * 8;
    const c = ix[t + 2] * 8;
    six +=
      v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) -
      v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) +
      v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
  }
  return six / 6;
}

/**
 * Several shapes as one, so that parts of one material which never move apart are drawn in one go.
 * `parts` is [{ geometry, at: [x, y, z], turn?: ['x' | 'y' | 'z', radians] }]: each shape is turned
 * about one of its own axes (the way an entity's Euler rotation about that axis turns it), then moved
 * to `at`. Returns a geometry in the same layout.
 */
export function mergeGeometry(parts) {
  let floats = 0;
  let count = 0;
  for (const p of parts) {
    floats += p.geometry.vertices.length;
    count += p.geometry.indices.length;
  }
  const vertices = new Float32Array(floats);
  const indices = new Uint32Array(count);
  let vo = 0;
  let io = 0;
  for (const p of parts) {
    const src = p.geometry.vertices;
    const [axis, angle] = p.turn || ['y', 0];
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    // The two coordinates that turn, in the order that makes a positive angle right-handed about the axis.
    const [a, b] = axis === 'x' ? [1, 2] : axis === 'y' ? [2, 0] : [0, 1];
    const base = vo / 8;
    for (let i = 0; i < src.length; i += 8) {
      for (const o of [0, 3]) {
        const v = [src[i + o], src[i + o + 1], src[i + o + 2]];
        const va = v[a] * c - v[b] * s;
        const vb = v[a] * s + v[b] * c;
        v[a] = va;
        v[b] = vb;
        for (let k = 0; k < 3; k++) vertices[vo + i + o + k] = v[k] + (o === 0 ? p.at[k] : 0);
      }
      vertices[vo + i + 6] = src[i + 6];
      vertices[vo + i + 7] = src[i + 7];
    }
    for (let i = 0; i < p.geometry.indices.length; i++) indices[io + i] = p.geometry.indices[i] + base;
    vo += src.length;
    io += p.geometry.indices.length;
  }
  return { vertices, indices, version: 1 };
}
