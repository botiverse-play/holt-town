// The burst at the point of a hit: bright sparks, and chips in the colour of what was struck.
//
// Both are pools of the engine's ProjectileSystem3D: fixed-size arrays, one instanced draw each, gravity,
// drag, a bounce off the ground and a lifetime per particle. (The engine's ParticleSystem3D would be the
// obvious part, but it draws nothing on the WebGL2 renderer; instanced meshes draw on both.)
import { PhysicalMaterial3D, ProjectileSystem3D, createBoxGeometry, fireProjectile3D } from '@holtjs/stage/entity';

/** Most sparks and most chips in the air at once; the oldest give way to new ones. */
const MAX_SPARKS = 48;
const MAX_CHIPS = 64;

/** Chip colour per kind of thing struck. */
const CHIP_COLORS = {
  dummy: 0xd9c39a, board: 0xe8dcc0, crate: 0xc79a5e, cone: 0xf26a1b, person: 0xfff4d6,
  bin: 0x3d6b52, parcel: 0xd9c9a3, stone: 0xb9b4a8,
};

export function createHitFx(scene) {
  const root = scene.createRootEntity('HitFx');
  const pool = (name, capacity, geometry, material, bounce) =>
    root.createChild(name).addComponent(ProjectileSystem3D).configure({
      capacity,
      gravity: 14,
      geometry,
      material,
      groundY: 0,
      retireOnImpact: false,
      bounceRestitution: bounce,
      castShadow: false,
      receiveShadow: false,
    });
  // A spark is a sliver that points the way it flies (the pool turns each one along its velocity).
  const sparks = pool(
    'Sparks',
    MAX_SPARKS,
    createBoxGeometry(0.3, 0.3, 1),
    new PhysicalMaterial3D({ color: 0xffffff, roughness: 0.6, metalness: 0, emissive: 0xffd27a, emissiveIntensity: 3.2 }),
    0.2,
  );
  const chips = pool(
    'Chips',
    MAX_CHIPS,
    createBoxGeometry(0.9, 0.35, 1),
    new PhysicalMaterial3D({ color: 0xffffff, roughness: 0.85, metalness: 0 }),
    0.35,
  );

  // One launch record, reused for every particle.
  const shot = { position: [0, 0, 0], velocity: [0, 0, 0], scale: 1, lifetime: 1, color: 0xffffff, drag: 0, spinRateRad: 0 };
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  function spray(system, count, point, dx, dz, along, spread, up, size, life, drag, spin, color) {
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const s = spread * (0.35 + 0.65 * rand());
      const f = along * (0.3 + 0.7 * rand());
      shot.position[0] = point[0];
      shot.position[1] = point[1];
      shot.position[2] = point[2];
      shot.velocity[0] = dx * f + Math.sin(a) * s;
      shot.velocity[1] = up * (0.3 + 0.7 * rand());
      shot.velocity[2] = dz * f + Math.cos(a) * s;
      shot.scale = size * (0.6 + 0.8 * rand());
      shot.lifetime = life * (0.6 + 0.6 * rand());
      shot.drag = drag;
      shot.spinRateRad = spin * (rand() - 0.5);
      shot.color = color;
      fireProjectile3D(system.pool, shot);
    }
  }

  /**
   * A hit at `point` ([x, y, z]) on a thing of `kind`, the blow going along (dx, dz) with `power`.
   * `broke`: the thing came apart, so more flies.
   */
  function burst(kind, point, dx, dz, power, broke = false) {
    const p = Math.min(3, power);
    spray(sparks, Math.round(4 + 2 * p), point, dx, dz, 2.2 + p, 2.4, 3.2, 0.055, 0.22, 2.5, 0, 0xffffff);
    spray(chips, Math.round((broke ? 10 : 3) + 2 * p), point, dx, dz, 1.6 + 0.8 * p, broke ? 2.6 : 1.5, 3.4, 0.075, 0.7, 0.8, 26, CHIP_COLORS[kind] || 0xffffff);
  }

  return { burst, sparks, chips };
}
