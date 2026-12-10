// Smoke, fire, sparks and dust: one fixed pool of soft sprites, simulated here and drawn as one batch
// (src/puffs.js). Pure logic: typed arrays, no allocation after `createPuffs`.

/** Kinds of puff. Each row: how it moves, grows, fades and what colour it is drawn in. */
export const PUFF = { smoke: 0, soot: 1, fire: 2, spark: 3, dust: 4 };

export const PUFF_KINDS = [
  // smoke: grey, drifts up, swells
  { life: [1.6, 2.6], size: [0.6, 1.0], grow: 1.3, rise: 1.5, spread: 0.4, gravity: 0, drag: 0.6, opacity: 0.62, color: 0x77777a },
  // soot: the black column over a wreck
  { life: [2.4, 3.6], size: [0.9, 1.4], grow: 1.5, rise: 2.2, spread: 0.5, gravity: 0, drag: 0.4, opacity: 0.85, color: 0x1c1b1a },
  // fire: short tongues that shrink as they climb
  { life: [0.4, 0.8], size: [0.7, 1.15], grow: -0.7, rise: 2.6, spread: 0.7, gravity: 0, drag: 0.2, opacity: 0.95, color: 0xff8a1e },
  // spark: thrown from the contact point, falls
  { life: [0.3, 0.7], size: [0.08, 0.15], grow: 0, rise: 2.2, spread: 4.5, gravity: -9.8, drag: 0.4, opacity: 1, color: 0xffd866 },
  // dust: a low pale burst that hangs for a moment
  { life: [0.6, 1.1], size: [0.5, 0.9], grow: 1.4, rise: 0.5, spread: 1.6, gravity: 0, drag: 2.2, opacity: 0.4, color: 0xc9bda6 },
];

export function createPuffs(capacity = 160, seed = 9157) {
  return {
    capacity,
    count: 0,
    kind: new Uint8Array(capacity),
    /** Serial number of the puff in each slot, so the renderer knows when a slot shows a new one. */
    born: new Uint32Array(capacity),
    x: new Float32Array(capacity),
    y: new Float32Array(capacity),
    z: new Float32Array(capacity),
    vx: new Float32Array(capacity),
    vy: new Float32Array(capacity),
    vz: new Float32Array(capacity),
    age: new Float32Array(capacity),
    life: new Float32Array(capacity),
    size0: new Float32Array(capacity),
    births: 0,
    rng: seed >>> 0 || 1,
  };
}

function rand(pool) {
  let s = pool.rng;
  s ^= s << 13;
  s ^= s >>> 17;
  s ^= s << 5;
  pool.rng = s >>> 0;
  return pool.rng / 4294967296;
}

/**
 * Start `n` puffs of `kind` at (x, y, z), each inheriting the velocity (ivx, ivy, ivz) of what emits it.
 * When the pool is full the request is dropped: effects never grow the pool. Returns how many started.
 */
export function emitPuffs(pool, kind, n, x, y, z, ivx = 0, ivy = 0, ivz = 0) {
  const k = PUFF_KINDS[kind];
  let started = 0;
  for (let j = 0; j < n && pool.count < pool.capacity; j++) {
    const i = pool.count++;
    const a = rand(pool) * Math.PI * 2;
    const r = Math.sqrt(rand(pool)) * k.spread;
    pool.kind[i] = kind;
    pool.born[i] = ++pool.births;
    pool.x[i] = x + Math.cos(a) * r * 0.12;
    pool.y[i] = y + rand(pool) * 0.1;
    pool.z[i] = z + Math.sin(a) * r * 0.12;
    pool.vx[i] = ivx + Math.cos(a) * r;
    pool.vy[i] = ivy + k.rise * (0.6 + rand(pool) * 0.8);
    pool.vz[i] = ivz + Math.sin(a) * r;
    pool.age[i] = 0;
    pool.life[i] = k.life[0] + rand(pool) * (k.life[1] - k.life[0]);
    pool.size0[i] = k.size[0] + rand(pool) * (k.size[1] - k.size[0]);
    started++;
  }
  return started;
}

/** Advance every puff; the dead are removed by moving the last live one into their slot. */
export function stepPuffs(pool, dt) {
  for (let i = 0; i < pool.count; ) {
    const age = pool.age[i] + dt;
    if (age >= pool.life[i]) {
      const last = --pool.count;
      if (i !== last) {
        pool.kind[i] = pool.kind[last];
        pool.born[i] = pool.born[last];
        pool.x[i] = pool.x[last];
        pool.y[i] = pool.y[last];
        pool.z[i] = pool.z[last];
        pool.vx[i] = pool.vx[last];
        pool.vy[i] = pool.vy[last];
        pool.vz[i] = pool.vz[last];
        pool.age[i] = pool.age[last];
        pool.life[i] = pool.life[last];
        pool.size0[i] = pool.size0[last];
      }
      continue; // the slot holds another puff now: step that one
    }
    const k = PUFF_KINDS[pool.kind[i]];
    const keep = Math.exp(-k.drag * dt);
    pool.vx[i] *= keep;
    pool.vz[i] *= keep;
    pool.vy[i] = pool.vy[i] * keep + k.gravity * dt;
    pool.x[i] += pool.vx[i] * dt;
    pool.y[i] += pool.vy[i] * dt;
    pool.z[i] += pool.vz[i] * dt;
    pool.age[i] = age;
    i++;
  }
  return pool.count;
}

/** Drawn size (m) of puff `i` now. */
export function puffSize(pool, i) {
  const k = PUFF_KINDS[pool.kind[i]];
  return Math.max(0.02, pool.size0[i] * (1 + k.grow * (pool.age[i] / pool.life[i])));
}

/** Drawn opacity (0..1) of puff `i` now: a quick fade in, a long fade out. */
export function puffOpacity(pool, i) {
  const k = PUFF_KINDS[pool.kind[i]];
  const t = pool.age[i] / pool.life[i];
  return k.opacity * Math.min(1, t * 8) * (1 - t) * (1 - t * 0.35);
}

/**
 * A steady emitter: returns how many puffs to start this frame for `rate` per second, carrying the
 * fraction over in `carry` (an object with a number `acc`), so the rate holds at any frame rate.
 */
export function emitCount(carry, rate, dt) {
  carry.acc += rate * dt;
  const n = Math.floor(carry.acc);
  carry.acc -= n;
  return n;
}
