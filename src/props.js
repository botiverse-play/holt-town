// Cones, crates, bins and parcels: what they look like, and how the bodies that stand in for them
// (src/bodies.js) are shown. A body there stays upright; the tumbling of a prop that has been hit
// hard is drawn here from the velocity the body reports, and it is laid on its side when it stops.
import { MeshRenderer, PhysicalMaterial3D, createBoxGeometry, createConeGeometry, createCylinderGeometry } from '@holtjs/stage/entity';
import { SLEEP } from './logic/impact.js';
import { PROPS, PROP_KINDS } from './logic/layout.js';
import { boxHalfHeight, layFlat, rollAbout } from './logic/tumble.js';

const TUMBLE_SPEED = 1.7; // m/s over the ground: faster than this a prop rolls over rather than slides
const LAY_RATE = 9;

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
  const quat = [0, 0, 0, 1];
  const props = PROPS.map((spec) => {
    const kind = PROP_KINDS[spec.kind];
    const entity = root.createChild(spec.id);
    looks[spec.kind](entity);
    const y = groundAt(spec.x, spec.z) + kind.half[1] * (1 + 2 * spec.tier);
    const body = bodies.addBox({ half: kind.half, mass: kind.mass, x: spec.x, y, z: spec.z, yaw: spec.yaw });
    const prop = { spec, half: kind.half, entity, body, home: [spec.x, y, spec.z], q: [0, 0, 0, 1], tumbled: false, settled: false, away: 0, kickWait: 0 };
    body.owner = prop;
    show(prop);
    prop.settled = true;
    return prop;
  });

  function show(prop) {
    const p = prop.body.position;
    const q = prop.tumbled ? prop.q : prop.body.rotation;
    const lift = prop.tumbled ? boxHalfHeight(q, prop.half) - prop.half[1] : 0;
    prop.entity.transform.setPosition(p[0], p[1] + lift, p[2]);
    prop.entity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
  }

  function goHome(prop) {
    bodies.place(prop.body, prop.home[0], prop.home[1], prop.home[2], prop.spec.yaw);
    prop.tumbled = false;
    prop.away = 0;
    show(prop);
    prop.settled = true;
  }

  /** After `bodies.step`: move what moved. `player` is { x, z }. */
  function update(dt, player) {
    for (const prop of props) {
      const body = prop.body;
      if (prop.kickWait > 0) prop.kickWait -= dt;
      if (body.awake) {
        prop.settled = false;
        const v = body.velocity;
        const speed = Math.hypot(v[0], v[2]);
        if (speed > TUMBLE_SPEED) {
          if (!prop.tumbled) {
            prop.tumbled = true;
            prop.q[0] = body.rotation[0];
            prop.q[1] = body.rotation[1];
            prop.q[2] = body.rotation[2];
            prop.q[3] = body.rotation[3];
          }
          // Rolling the way it goes: about the horizontal axis across its path.
          const reach = Math.max(prop.half[0], prop.half[1]);
          rollAbout(prop.q, v[2] / speed, -v[0] / speed, (speed / reach) * 0.5 * dt, prop.q);
        } else if (prop.tumbled) {
          layFlat(prop.q, prop.half, Math.min(1, LAY_RATE * dt), quat);
          prop.q[0] = quat[0];
          prop.q[1] = quat[1];
          prop.q[2] = quat[2];
          prop.q[3] = quat[3];
        }
        show(prop);
      } else if (!prop.settled) {
        // Asleep: finish lying down, then leave it alone.
        const left = prop.tumbled ? layFlat(prop.q, prop.half, Math.min(1, LAY_RATE * dt), quat) : 0;
        if (prop.tumbled) {
          prop.q[0] = quat[0];
          prop.q[1] = quat[1];
          prop.q[2] = quat[2];
          prop.q[3] = quat[3];
        }
        show(prop);
        if (left < 0.01) prop.settled = true;
      }
      // Knocked about and nobody near for a while: someone has tidied up.
      const p = body.position;
      const moved = prop.tumbled || Math.abs(p[0] - prop.home[0]) + Math.abs(p[2] - prop.home[2]) + Math.abs(p[1] - prop.home[1]) > 0.25;
      if (moved && !body.awake && Math.hypot(player.x - p[0], player.z - p[2]) > SLEEP.homeRadius) {
        prop.away += dt;
        if (prop.away >= SLEEP.homeSec) goHome(prop);
      } else {
        prop.away = 0;
      }
    }
  }

  return { props, update, goHome };
}
