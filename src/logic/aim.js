// Aiming a ranged weapon: when the aim mode is on, where its over-the-shoulder camera sits, what the
// crosshair's ray meets, where the pellet leaves from and whether its way there is clear. Pure logic.
//
// Angles as everywhere else: yaw 0 looks along +Z and grows toward +X; the aim's `pitch` is the
// elevation of the line of sight, up positive (the follow camera's own `pitch` is its height on its
// orbit, and is left alone while aiming).

export const AIM = {
  /** Getting into and out of the aim view (s). */
  ease: 0.2,
  /** The camera behind the right shoulder: metres back along the line of sight, to the right, above the soles. */
  distance: 2.9,
  shoulder: 0.85,
  height: 2.0,
  /** Looking steeply up it closes in, so it stays out of the ground a little longer. */
  closeIn: 0.35,
  /** Vertical field of view while aiming (degrees); the walking view's is in src/world.js. */
  fov: 38,
  /** How far the line of sight tips down and up (rad). */
  minPitch: -1.05,
  maxPitch: 1.2,
  /** Mouse and drag are this much slower than in the walking view (the picture is magnified). */
  turn: 0.62,
  /** Walking pace while aiming, as a fraction of the jog. */
  speed: 0.5,
  /** The crosshair's ray is followed this far (m) ... */
  range: 60,
  /** ... and with nothing on it the shot is meant for the point this far along it. */
  far: 30,
};

/** `held`: the aim button is down. `on`: the aim mode is. `blend`: 0 the walking view .. 1 the aim view. */
export function createAim() {
  return { held: false, on: false, blend: 0, pitch: 0 };
}

/**
 * The aim mode is on while the button is held on foot with a ranged weapon in hand (`ranged`: its
 * entry in WEAPONS has one). In a vehicle, with the fists or a blade, the button does nothing.
 */
export function aimWanted(held, mode, ranged) {
  return Boolean(held) && mode === 'foot' && Boolean(ranged);
}

/**
 * Once a frame. Returns 'enter' or 'leave' on the frame the mode changes, else null. Entering starts
 * with a level line of sight: the walking view looks down on the hero, which is no place to aim from.
 */
export function stepAim(aim, dt, wanted) {
  let change = null;
  if (wanted !== aim.on) {
    aim.on = wanted;
    change = wanted ? 'enter' : 'leave';
    if (wanted) aim.pitch = 0;
  }
  const step = AIM.ease > 0 ? dt / AIM.ease : 1;
  aim.blend = wanted ? Math.min(1, aim.blend + step) : Math.max(0, aim.blend - step);
  return change;
}

/** The blend with its ends eased (smoothstep). */
export function aimEase(blend) {
  const k = Math.max(0, Math.min(1, blend));
  return k * k * (3 - 2 * k);
}

/** Mouse or drag while aiming: dx/dy in CSS pixels. Right turns right; up looks up. */
export function orbitAim(cam, aim, dx, dy) {
  cam.yaw -= dx * 0.0052 * AIM.turn;
  aim.pitch = Math.max(AIM.minPitch, Math.min(AIM.maxPitch, aim.pitch - dy * 0.004 * AIM.turn));
  cam.idle = 0;
}

/** Unit vector of the line of sight at (yaw, pitch), written to `out`. */
export function sightDirection(yaw, pitch, out = [0, 0, 0]) {
  const flat = Math.cos(pitch);
  out[0] = Math.sin(yaw) * flat;
  out[1] = Math.sin(pitch);
  out[2] = Math.cos(yaw) * flat;
  return out;
}

/**
 * The aim view for a body with its soles at (x, y, z): the camera behind the right shoulder, looking
 * along (yaw, pitch). The screen centre is exactly that direction, wherever the ground pushes the camera.
 * Returns { position, target }.
 */
export function aimView(x, y, z, yaw, pitch, minHeightAt = null, out = { position: [0, 0, 0], target: [0, 0, 0] }) {
  const dir = sightDirection(yaw, pitch, out.target);
  const dx = dir[0];
  const dy = dir[1];
  const dz = dir[2];
  const back = AIM.distance * (1 - AIM.closeIn * Math.max(0, dy));
  // Screen-right of a view along `yaw` is (-cos yaw, sin yaw).
  const px = x - Math.cos(yaw) * AIM.shoulder - dx * back;
  const pz = z + Math.sin(yaw) * AIM.shoulder - dz * back;
  let py = y + AIM.height - dy * back;
  if (minHeightAt) py = Math.max(py, minHeightAt(px, pz) + 0.3);
  out.position[0] = px;
  out.position[1] = py;
  out.position[2] = pz;
  out.target[0] = px + dx * 8;
  out.target[1] = py + dy * 8;
  out.target[2] = pz + dz * 8;
  return out;
}

/** The view `k` (0..1, already eased) of the way from view `a` to view `b`, written to `out`. */
export function mixViews(a, b, k, out = { position: [0, 0, 0], target: [0, 0, 0] }) {
  for (let i = 0; i < 3; i++) {
    out.position[i] = a.position[i] + (b.position[i] - a.position[i]) * k;
    out.target[i] = a.target[i] + (b.target[i] - a.target[i]) * k;
  }
  return out;
}

/** The field of view `k` of the way into the aim (degrees). */
export function aimFov(baseFov, k) {
  return baseFov + (AIM.fov - baseFov) * k;
}

/** The move stick while aiming: slower, and never a sprint. `move` is the world-space stick; written to `out`. */
export function aimMove(move, out = { x: 0, z: 0 }) {
  out.x = move.x * AIM.speed;
  out.z = move.z * AIM.speed;
  return out;
}

/**
 * How the right arm holds the weapon up while aiming, as a wrist direction in body space (+X left,
 * +Z ahead; see `carry` in src/weapons.js): out in front of the shoulder, following the line of sight.
 * `pull` (0..1) is how far the sling is drawn: the arm comes back toward the cheek with it.
 */
export function aimCarry(pitch, pull = 0, out = { dir: [0, 0, 1], straight: 0.9 }) {
  const p = Math.max(-0.9, Math.min(1.1, pitch));
  out.dir[0] = -0.1 - 0.16 * pull;
  out.dir[1] = 0.06 + Math.sin(p) + 0.1 * pull;
  out.dir[2] = Math.cos(p);
  out.straight = 0.9 - 0.36 * pull;
  return out;
}

/**
 * How far along the ray the body at (x, y, z) is passed. The camera stands behind the hero: whatever is
 * between the two is not what the crosshair is on, so the ray is followed from here.
 */
export function rayPast(origin, dir, x, y, z, margin = 0.5) {
  return Math.max(0, (x - origin[0]) * dir[0] + (y - origin[1]) * dir[1] + (z - origin[2]) * dir[2] + margin);
}

function sphereEntry(o, d, cx, cy, cz, r, from) {
  const mx = o[0] - cx;
  const my = o[1] - cy;
  const mz = o[2] - cz;
  const b = mx * d[0] + my * d[1] + mz * d[2];
  const c = mx * mx + my * my + mz * mz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const root = Math.sqrt(disc);
  const t0 = -b - root;
  if (t0 >= from) return t0;
  return -b + root >= from ? from : Infinity; // the ray starts inside it
}

/** Entry of [lo, hi] along one axis; narrows `span` ([enter, exit]). False if the ray misses the slab. */
function slab(o, d, lo, hi, span) {
  if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
  let t0 = (lo - o) / d;
  let t1 = (hi - o) / d;
  if (t0 > t1) [t0, t1] = [t1, t0];
  if (t0 > span[0]) span[0] = t0;
  if (t1 < span[1]) span[1] = t1;
  return span[0] <= span[1];
}

const span = [0, 0];

/**
 * Where the ray enters collider `c` ({ kind: 'circle', x, z, r } or { kind: 'box', x, z, hx, hz, yaw },
 * standing from the ground up to `deck` or `top`; with neither it is a wall of any height): the distance
 * along the ray, not before `from`, or Infinity. The same solid a pellet meets (solidAt in weapons.js).
 */
export function rayCollider(o, d, c, from = 0) {
  const top = c.deck ?? c.top ?? Infinity;
  span[0] = from;
  span[1] = Infinity;
  // (One that says where its underside is, a thing off the ground, is solid only from there up.)
  const bottom = c.bottom ?? -Infinity;
  if ((top !== Infinity || bottom !== -Infinity) && !slab(o[1], d[1], bottom, top, span)) return Infinity;
  const ox = o[0] - c.x;
  const oz = o[2] - c.z;
  if (c.kind === 'circle') {
    const a = d[0] * d[0] + d[2] * d[2];
    const cc = ox * ox + oz * oz - c.r * c.r;
    if (a < 1e-12) return cc <= 0 ? span[0] : Infinity;
    const b = ox * d[0] + oz * d[2];
    const disc = b * b - a * cc;
    if (disc < 0) return Infinity;
    const root = Math.sqrt(disc);
    span[0] = Math.max(span[0], (-b - root) / a);
    span[1] = Math.min(span[1], (-b + root) / a);
    return span[0] <= span[1] ? span[0] : Infinity;
  }
  const sin = Math.sin(c.yaw || 0);
  const cos = Math.cos(c.yaw || 0);
  if (!slab(ox * cos - oz * sin, d[0] * cos - d[2] * sin, -c.hx, c.hx, span)) return Infinity;
  if (!slab(ox * sin + oz * cos, d[0] * sin + d[2] * cos, -c.hz, c.hz, span)) return Infinity;
  return span[0];
}

/** Where the ray goes under the ground `groundAt(x, z)` between `from` and `to` (m along it), or Infinity. */
export function rayGround(o, d, groundAt, from, to, step = 0.5) {
  const above = (t) => o[1] + d[1] * t - groundAt(o[0] + d[0] * t, o[2] + d[2] * t);
  if (above(from) <= 0) return from;
  let a = from;
  for (let t = from + step; a < to; t += step) {
    const b = Math.min(t, to);
    if (above(b) <= 0) {
      let lo = a;
      let hi = b;
      for (let k = 0; k < 8; k++) {
        const mid = (lo + hi) / 2;
        if (above(mid) <= 0) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    a = b;
  }
  return Infinity;
}

/**
 * What the crosshair is on: the first thing the ray (`origin`, unit `dir`) meets after `from` metres.
 *   targets   things that can be struck ({ x, y, z, r, live, hitHeight }): the spheres a pellet strikes
 *   solids    arrays of colliders (the town's, whatever is parked)
 *   groundAt  height of the terrain at (x, z)
 * Written to `out`: { kind: 'target' | 'solid' | 'ground' | 'none', index (of the target, else -1),
 * distance (m along the ray), point }. With nothing within `range` the point is `far` metres along the ray.
 */
export function castAim(origin, dir, { targets = [], solids = [], groundAt = null, from = 0, range = AIM.range, far = AIM.far }, out = {}) {
  let best = range;
  let kind = 'none';
  let index = -1;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t.live) continue;
    const at = sphereEntry(origin, dir, t.x, t.y + (t.hitHeight ?? 0.5), t.z, t.r + 0.08, from);
    if (at < best) {
      best = at;
      kind = 'target';
      index = i;
    }
  }
  for (const list of solids) {
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const at = rayCollider(origin, dir, list[i], from);
      if (at < best) {
        best = at;
        kind = 'solid';
        index = -1;
      }
    }
  }
  if (groundAt && from < best) {
    const at = rayGround(origin, dir, groundAt, from, best);
    if (at < best) {
      best = at;
      kind = 'ground';
      index = -1;
    }
  }
  const distance = kind === 'none' ? Math.max(from, far) : best;
  out.kind = kind;
  out.index = index;
  out.distance = distance;
  out.point = out.point || [0, 0, 0];
  out.point[0] = origin[0] + dir[0] * distance;
  out.point[1] = origin[1] + dir[1] * distance;
  out.point[2] = origin[2] + dir[2] * distance;
  return out;
}

/**
 * Where an aimed pellet leaves from, for a body with its soles at (x, y, z) looking along `yaw`: ahead of
 * the right shoulder, on the camera's side of the body and at eye height, so its line to the point aimed
 * at runs close beside the crosshair's ray, and what the crosshair sees past the pellet passes too.
 */
export const MUZZLE = { ahead: 0.6, right: 0.42, up: 1.5 };

export function muzzlePoint(x, y, z, yaw, out = [0, 0, 0]) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  out[0] = x + sin * MUZZLE.ahead - cos * MUZZLE.right;
  out[1] = y + MUZZLE.up;
  out[2] = z + cos * MUZZLE.ahead + sin * MUZZLE.right;
  return out;
}

const way = { point: [0, 0, 0] };
const wayDir = [0, 0, 1];
const wayOptions = { targets: null, solids: null, groundAt: null, from: 0, range: 0, far: 0 };

/**
 * Is the pellet's way from `muzzle` to what the crosshair is on (`aimed`, as castAim left it) blocked?
 * The crosshair's ray starts at the camera, the pellet at the hand: something close beside the hero can
 * stand in the one and not the other. The flight is flat enough to be taken as the straight line. `scene`
 * is what castAim was given. Returns null (clear), or { kind, index, distance, point } of what is in the
 * way (kept and overwritten by the next call).
 */
export function wayBlocked(muzzle, aimed, scene, slack = 0.4) {
  const dx = aimed.point[0] - muzzle[0];
  const dy = aimed.point[1] - muzzle[1];
  const dz = aimed.point[2] - muzzle[2];
  const d = Math.hypot(dx, dy, dz);
  if (d <= slack) return null;
  wayDir[0] = dx / d;
  wayDir[1] = dy / d;
  wayDir[2] = dz / d;
  wayOptions.targets = scene.targets;
  wayOptions.solids = scene.solids;
  wayOptions.groundAt = scene.groundAt;
  wayOptions.range = d - slack;
  wayOptions.far = d;
  castAim(muzzle, wayDir, wayOptions, way);
  if (way.kind === 'none') return null;
  // The thing aimed at, met a little sooner from the side: that is a hit, not a block.
  if (way.kind === 'target' && aimed.kind === 'target' && way.index === aimed.index) return null;
  return way;
}
