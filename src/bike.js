// The rideable bicycle. Motion comes from the engine's single-track drift model
// (createBicycleDriftState3D / evaluateBicycleDriftStep3D) tuned to bicycle numbers;
// the mesh is assembled from engine primitives.
import {
  MeshRenderer,
  PhysicalMaterial3D,
  createBicycleDriftState3D,
  createBoxGeometry,
  createConeGeometry,
  createCylinderGeometry,
  createTorusGeometry,
  evaluateBicycleDriftStep3D,
} from '@holtjs/stage/entity';
import { constrainToWalkable, standHeight } from './logic/layout.js';

export const BIKE_TUNING = {
  wheelbase: 1.04,
  wheelRadius: 0.34,
  maxSteerRad: 0.5,
  steerResponseRate: 6,
  engineAccel: 5.2,
  brakeDecel: 9,
  maxSpeed: 10.5,
  maxReverseSpeed: 1.6,
  rollingDrag: 0.5,
};

const REAR_Z = -0.5;
const FRONT_Z = 0.54;
const AXLE_Y = 0.34;

function part(parent, name, geometry, material) {
  const e = parent.createChild(name);
  const mr = e.addComponent(MeshRenderer);
  mr.geometry = geometry;
  mr.material = material;
  return e;
}

/** A tube between two points in the bike's YZ plane. */
function tube(parent, name, [ay, az], [by, bz], radius, material) {
  const dy = by - ay;
  const dz = bz - az;
  const e = part(parent, name, createCylinderGeometry(radius, radius, Math.hypot(dy, dz), 8), material);
  e.transform.setPosition(0, (ay + by) / 2, (az + bz) / 2);
  e.transform.setRotationEuler(Math.atan2(dz, dy), 0, 0);
  return e;
}

function wheel(parent, name, z, tyre, steel) {
  const hub = parent.createChild(name);
  hub.transform.setPosition(0, AXLE_Y, z);
  const spin = hub.createChild('Spin');
  const ring = part(spin, 'Tyre', createTorusGeometry(0.3, 0.04, 8, 28), tyre);
  ring.transform.setRotationEuler(0, 0, Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const spoke = part(spin, 'Spoke', createCylinderGeometry(0.008, 0.008, 0.58, 5), steel);
    spoke.transform.setRotationEuler((i * Math.PI) / 3, 0, 0);
  }
  return spin;
}

export function createBike(scene, spawn) {
  const root = scene.createRootEntity('Bicycle');
  const frame = new PhysicalMaterial3D({ color: 0x1fa187, roughness: 0.35, metalness: 0.55 });
  const steel = new PhysicalMaterial3D({ color: 0xc9ced6, roughness: 0.3, metalness: 0.85 });
  const tyre = new PhysicalMaterial3D({ color: 0x1c1c20, roughness: 0.9, metalness: 0 });
  const leather = new PhysicalMaterial3D({ color: 0x5b3a26, roughness: 0.7, metalness: 0 });

  const bb = [0.3, -0.04];
  const seat = [0.84, -0.24];
  const head = [0.86, 0.34];
  tube(root, 'SeatTube', bb, seat, 0.022, frame);
  tube(root, 'DownTube', bb, [0.78, 0.36], 0.024, frame);
  tube(root, 'TopTube', [0.8, -0.22], head, 0.02, frame);
  tube(root, 'ChainStay', bb, [AXLE_Y, REAR_Z], 0.016, frame);
  tube(root, 'SeatStay', [0.8, -0.22], [AXLE_Y, REAR_Z], 0.014, frame);
  const saddle = part(root, 'Saddle', createBoxGeometry(0.16, 0.05, 0.28, 0.02), leather);
  saddle.transform.setPosition(0, 0.88, -0.26);

  const rearSpin = wheel(root, 'RearWheel', REAR_Z, tyre, steel);

  // Everything that turns with the handlebars pivots about the head tube.
  const steer = root.createChild('Steer');
  steer.transform.setPosition(0, 0, 0.36);
  tube(steer, 'Fork', [0.98, -0.03], [AXLE_Y, FRONT_Z - 0.36], 0.02, steel);
  const bar = part(steer, 'Handlebar', createCylinderGeometry(0.016, 0.016, 0.52, 8), steel);
  bar.transform.setPosition(0, 0.98, -0.03);
  bar.transform.setRotationEuler(0, 0, Math.PI / 2);
  const frontSpin = wheel(steer, 'FrontWheel', FRONT_Z - 0.36, tyre, steel);

  const crank = root.createChild('Crank');
  crank.transform.setPosition(0, bb[0], bb[1]);
  for (const side of [-1, 1]) {
    const arm = part(crank, 'CrankArm', createBoxGeometry(0.02, 0.17, 0.03), steel);
    arm.transform.setPosition(side * 0.08, side * 0.085, 0);
    const pedal = part(crank, 'Pedal', createBoxGeometry(0.1, 0.02, 0.07), tyre);
    pedal.transform.setPosition(side * 0.14, side * 0.17, 0);
  }

  const kick = part(root, 'Kickstand', createCylinderGeometry(0.01, 0.01, 0.34, 6), steel);
  kick.transform.setPosition(-0.1, 0.16, -0.2);
  kick.transform.setRotationEuler(0, 0, -0.55);

  const state = createBicycleDriftState3D({ x: spawn.x, z: spawn.z, yawRad: spawn.yaw });
  // A bobbing pointer above the parked bike so it can be found from across the square.
  const marker = scene.createRootEntity('BicycleMarker');
  const glow = new PhysicalMaterial3D({ color: 0xffc83d, roughness: 0.4, metalness: 0, emissive: 0xffc83d, emissiveIntensity: 1.6 });
  part(marker, 'Pointer', createConeGeometry(0.22, 0.42, 16), glow).transform.setRotationEuler(Math.PI, 0, 0);
  const bike = { root, steer, rearSpin, frontSpin, crank, kick, marker, markerTime: 0, state, lean: 0, crankAngle: 0, parkedLean: -0.14 };
  syncBikeVisual(bike, 0, false);
  return bike;
}

/** Advance the bike with rider input. stick.y = pedal / brake, stick.x = steer right. */
export function stepBike(bike, dt, stick, collision, dynamicBlockers) {
  const s = bike.state;
  const prev = { x: s.x, z: s.z };
  evaluateBicycleDriftStep3D(s, {
    dt,
    throttle: stick.y,
    steer: -stick.x, // +1 steers left in the engine model
    brake: Math.abs(stick.y) < 0.05 && Math.abs(s.forwardSpeed) < 0.6 ? 0.4 : 0,
    groundHeightY: standHeight(s.x, s.z),
    ...BIKE_TUNING,
  });
  let [x, z, hits] = collision.resolve(s.x, s.z, 0.5);
  for (const b of dynamicBlockers) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < b.r + 0.5 && d > 1e-4) {
      x = b.x + ((x - b.x) / d) * (b.r + 0.5);
      z = b.z + ((z - b.z) / d) * (b.r + 0.5);
      hits++;
    }
  }
  const [cx, cz] = constrainToWalkable(x, z, prev);
  if (cx !== x || cz !== z) hits++;
  if (hits > 0) {
    // The sim has no collision response: put the bike back and bleed speed so it slides along walls.
    s.x = cx;
    s.z = cz;
    const damp = Math.exp(-6 * dt);
    s.vx *= damp;
    s.vz *= damp;
  }
  s.y = standHeight(s.x, s.z);
  bike.crankAngle += (s.forwardSpeed / BIKE_TUNING.wheelRadius) * 0.42 * dt;
}

/** Write the sim state onto the mesh. A real bicycle leans into the turn (the engine model rolls outward, like a car). */
export function syncBikeVisual(bike, dt, ridden) {
  const s = bike.state;
  const targetLean = ridden
    ? Math.max(-0.42, Math.min(0.42, (s.forwardSpeed * s.yawRateRadPerSec) / 9.81) * 0.9)
    : bike.parkedLean;
  bike.lean += (targetLean - bike.lean) * (dt > 0 ? Math.min(1, dt * 8) : 1);
  // Rotation = yaw about +Y, then lean about the bike's own forward axis.
  const hy = s.yawRad / 2;
  const hl = -bike.lean / 2;
  const sy = Math.sin(hy);
  const cy = Math.cos(hy);
  const sl = Math.sin(hl);
  const cl = Math.cos(hl);
  bike.root.transform.setPosition(s.x, s.y, s.z);
  bike.root.transform.setRotationQuaternion(sy * sl, sy * cl, cy * sl, cy * cl);
  bike.steer.transform.setRotationEuler(0, s.steerAngleRad, 0);
  bike.rearSpin.transform.setRotationEuler(s.wheelSpinRad, 0, 0);
  bike.frontSpin.transform.setRotationEuler(s.wheelSpinRad, 0, 0);
  bike.crank.transform.setRotationEuler(bike.crankAngle, 0, 0);
  bike.kick.isActive = !ridden;
  bike.marker.isActive = !ridden;
  if (!ridden) {
    bike.markerTime += dt;
    bike.marker.transform.setPosition(s.x, s.y + 2.05 + Math.sin(bike.markerTime * 3) * 0.12, s.z);
    bike.marker.transform.setRotationEuler(0, bike.markerTime * 1.6, 0);
  }
}

/** World pose for the rider's root so the hips sit on the saddle and follow the lean. */
export function riderPose(bike) {
  const s = bike.state;
  const h = 0.5;
  const back = -0.24;
  const lx = h * Math.sin(bike.lean);
  const ly = h * Math.cos(bike.lean);
  const sin = Math.sin(s.yawRad);
  const cos = Math.cos(s.yawRad);
  const hy = s.yawRad / 2;
  const hl = -bike.lean / 2;
  return {
    x: s.x + lx * cos + back * sin,
    y: s.y + ly,
    z: s.z - lx * sin + back * cos,
    quat: [Math.sin(hy) * Math.sin(hl), Math.sin(hy) * Math.cos(hl), Math.cos(hy) * Math.sin(hl), Math.cos(hy) * Math.cos(hl)],
  };
}
