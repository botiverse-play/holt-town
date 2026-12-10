// Cones, crates, bins and parcels: what they look like. Each is a rigid body in src/bodies.js and is
// drawn where that body is, the way it lies; one that has been knocked about is stood back up at its
// place once the player has been away a while.
import { MeshRenderer, PhysicalMaterial3D, createBoxGeometry, createConeGeometry, createCylinderGeometry } from '@holtjs/stage/entity';
import { TIDY } from './logic/impact.js';
import { PROPS, PROP_KINDS } from './logic/layout.js';

function part(parent, geometry, material, y = 0) {
  const e = parent.createChild('Part');
  e.transform.setPosition(0, y, 0);
  const mr = e.addComponent(MeshRenderer);
  mr.geometry = geometry;
  mr.material = material;
  return e;
}

function kit() {
  const m = (color, roughness = 0.7) => new PhysicalMaterial3D({ color, roughness, metalness: 0.02 });
  const k = PROP_KINDS;
  const white = m(0xf3f1ea);
  const dark = m(0x23262b, 0.6);
  return {
    cone(e) {
      const [r, h] = k.cone.half;
      part(e, createBoxGeometry(r * 2, 0.04, r * 2), dark, -h + 0.02);
      part(e, createConeGeometry(r * 0.8, h * 2 - 0.04, 14), this.mat.cone, 0.02);
      part(e, createCylinderGeometry(r * 0.44, r * 0.56, 0.1, 14), white, 0.04);
    },
    crate(e) {
      const [w, h, d] = k.crate.half;
      part(e, createBoxGeometry(w * 2, h * 2, d * 2, 0.02), this.mat.crate);
      part(e, createBoxGeometry(w * 2 + 0.03, 0.09, d * 2 + 0.03), this.mat.slat, h - 0.1);
      part(e, createBoxGeometry(w * 2 + 0.03, 0.09, d * 2 + 0.03), this.mat.slat, -h + 0.1);
    },
    bin(e) {
      const [r, h] = k.bin.half;
      part(e, createCylinderGeometry(r, r * 0.86, h * 2 - 0.06, 16), this.mat.bin, -0.03);
      part(e, createCylinderGeometry(r * 1.06, r * 1.06, 0.06, 16), dark, h - 0.03);
    },
    parcel(e) {
      const [w, h, d] = k.parcel.half;
      part(e, createBoxGeometry(w * 2, h * 2, d * 2, 0.015), this.mat.parcel);
      part(e, createBoxGeometry(w * 2 + 0.01, h * 2 + 0.01, 0.07), this.mat.slat);
    },
    mat: {
      cone: m(k.cone.color, 0.55),
      crate: m(k.crate.color, 0.85),
      bin: m(k.bin.color, 0.5),
      parcel: m(k.parcel.color, 0.9),
      slat: m(0x8a6238, 0.85),
    },
  };
}

/**
 * Build every prop of the layout table and give each a body. `bodies` is src/bodies.js;
 * `groundAt(x, z)` the terrain.
 */
export function createProps(scene, { bodies, groundAt }) {
  const root = scene.createRootEntity('Props');
  const looks = kit();
  const props = PROPS.map((spec) => {
    const kind = PROP_KINDS[spec.kind];
    const entity = root.createChild(spec.id);
    looks[spec.kind](entity);
    const y = groundAt(spec.x, spec.z) + kind.half[1] * (1 + 2 * spec.tier);
    const body = bodies.addBox({ half: kind.half, mass: kind.mass, x: spec.x, y, z: spec.z, yaw: spec.yaw });
    const prop = { spec, half: kind.half, reach: Math.hypot(kind.half[0], kind.half[1], kind.half[2]), entity, body, home: [spec.x, y, spec.z], shown: false, away: 0, kickWait: 0 };
    body.owner = prop;
    show(prop);
    return prop;
  });

  function show(prop) {
    const p = prop.body.position;
    const q = prop.body.rotation;
    prop.entity.transform.setPosition(p[0], p[1], p[2]);
    prop.entity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
    prop.shown = !prop.body.awake;
  }

  /** How much the prop's own up axis points up: 1 standing, 0 on its side, -1 on its head. */
  function upright(prop) {
    const q = prop.body.rotation;
    return 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
  }

  /** Not where it stood, or not standing: lying on a side or leaning on something. */
  function displaced(prop) {
    const p = prop.body.position;
    const off = Math.abs(p[0] - prop.home[0]) + Math.abs(p[1] - prop.home[1]) + Math.abs(p[2] - prop.home[2]);
    return off > TIDY.moved || upright(prop) < TIDY.upright;
  }

  function goHome(prop) {
    bodies.place(prop.body, prop.home[0], prop.home[1], prop.home[2], prop.spec.yaw);
    prop.away = 0;
    show(prop);
  }

  /** After `bodies.step`: move what moved. `player` is { x, z }. */
  function update(dt, player) {
    for (const prop of props) {
      const body = prop.body;
      if (prop.kickWait > 0) prop.kickWait -= dt;
      // An awake body is drawn every frame; one that has fallen asleep once more, where it lies.
      if (body.awake || !prop.shown) show(prop);
      // The solver knows a cone as a box, and a box can come to rest on its top. A cone cannot stand
      // on its point: over it goes.
      if (prop.spec.kind === 'cone' && !body.awake && upright(prop) < -0.9) bodies.tip(body, 6, 3, 1.5);
      // Knocked about and nobody near for a while: someone has tidied up.
      const p = body.position;
      if (!body.awake && displaced(prop) && Math.hypot(player.x - p[0], player.z - p[2]) > TIDY.radius) {
        prop.away += dt;
        if (prop.away >= TIDY.afterSec) goHome(prop);
      } else {
        prop.away = 0;
      }
    }
  }

  return { props, update, goHome, displaced, upright };
}
