// The rideable bicycle. Motion comes from the engine's single-track drift model
// (createBicycleDriftState3D / evaluateBicycleDriftStep3D) tuned to bicycle numbers;
// the mesh is assembled from engine primitives.
import {
  MeshRenderer,
  PhysicalMaterial3D,
  createBicycleDriftState3D,
  createBoxGeometry,
  createCylinderGeometry,
  createTorusGeometry,
  evaluateBicycleDriftStep3D,
} from '@holtjs/stage/entity';
import { BIKE_FIT } from './logic/bikefit.js';
import { constrainToWalkable, standHeight } from './logic/layout.js';
import { createMarker, updateMarker } from './marker.js';

export const BIKE_TUNING = {
  wheelbase: BIKE_FIT.frontZ - BIKE_FIT.rearZ,
  wheelRadius: BIKE_FIT.wheelRadius,
  maxSteerRad: 0.5,
  steerResponseRate: 6,
  engineAccel: 5.2,
  brakeDecel: 9,
  maxSpeed: 10.5,
  maxReverseSpeed: 1.6,
  rollingDrag: 0.5,
};

/** Pedalling hard (the sprint key): this much more top speed and push, eased in and out. */
const BOOST = 1.3;

/** Crank turns per wheel turn. */
const GEAR = 0.3;
const REAR_Z = BIKE_FIT.rearZ;
const FRONT_Z = BIKE_FIT.frontZ;
const AXLE_Y = BIKE_FIT.wheelRadius;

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
  const tyreRadius = 0.035;
  const ring = part(spin, 'Tyre', createTorusGeometry(AXLE_Y - tyreRadius, tyreRadius, 8, 28), tyre);
  ring.transform.setRotationEuler(0, 0, Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const spoke = part(spin, 'Spoke', createCylinderGeometry(0.007, 0.007, (AXLE_Y - tyreRadius) * 2, 5), steel);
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

  const { saddle: seat, grip, steerZ, crankRadius, pedalX } = BIKE_FIT;
  const bb = [BIKE_FIT.bottomBracket.y, BIKE_FIT.bottomBracket.z];
  const seatTop = [seat.y - 0.03, seat.z];
  const headTop = [0.58, steerZ - 0.01];
  tube(root, 'SeatTube', bb, seatTop, 0.02, frame);
  tube(root, 'DownTube', bb, [0.5, steerZ], 0.022, frame);
  tube(root, 'TopTube', [seatTop[0] - 0.03, seat.z + 0.02], headTop, 0.018, frame);
  tube(root, 'ChainStay', bb, [AXLE_Y, REAR_Z], 0.014, frame);
  tube(root, 'SeatStay', [seatTop[0] - 0.03, seat.z], [AXLE_Y, REAR_Z], 0.012, frame);
  const saddle = part(root, 'Saddle', createBoxGeometry(0.15, 0.04, 0.24, 0.018), leather);
  saddle.transform.setPosition(0, seat.y - 0.02, seat.z);

  const rearSpin = wheel(root, 'RearWheel', REAR_Z, tyre, steel);

  // Everything that turns with the handlebars pivots about the head tube.
  const steer = root.createChild('Steer');
  steer.transform.setPosition(0, 0, steerZ);
  tube(steer, 'Fork', [0.6, 0], [AXLE_Y, FRONT_Z - steerZ], 0.018, steel);
  tube(steer, 'Stem', [0.6, 0], [grip.y, grip.z - steerZ], 0.014, steel);
  const bar = part(steer, 'Handlebar', createCylinderGeometry(0.014, 0.014, grip.x * 2 + 0.08, 8), steel);
  bar.transform.setPosition(0, grip.y, grip.z - steerZ);
  bar.transform.setRotationEuler(0, 0, Math.PI / 2);
  // The rider's hands are pulled to these two.
  const grips = [1, -1].map((side) => {
    const g = part(steer, 'Grip', createCylinderGeometry(0.02, 0.02, 0.08, 8), tyre);
    g.transform.setPosition(side * grip.x, grip.y, grip.z - steerZ);
    g.transform.setRotationEuler(0, 0, Math.PI / 2);
    return g;
  });
  const frontSpin = wheel(steer, 'FrontWheel', FRONT_Z - steerZ, tyre, steel);

  const crank = root.createChild('Crank');
  crank.transform.setPosition(0, bb[0], bb[1]);
  // Left pedal first (+X is the rider's left); the feet are pulled to these two.
  const pedals = [1, -1].map((side) => {
    const arm = part(crank, 'CrankArm', createBoxGeometry(0.018, crankRadius, 0.026), steel);
    arm.transform.setPosition(side * (pedalX - 0.045), (side * crankRadius) / 2, 0);
    const pedal = part(crank, 'Pedal', createBoxGeometry(0.085, 0.018, 0.075), tyre);
    pedal.transform.setPosition(side * pedalX, side * crankRadius, 0);
    return pedal;
  });

  const kick = part(root, 'Kickstand', createCylinderGeometry(0.009, 0.009, 0.255, 6), steel);
  kick.transform.setPosition(-0.075, 0.12, -0.15);
  kick.transform.setRotationEuler(0, 0, -0.55);

  const state = createBicycleDriftState3D({ x: spawn.x, z: spawn.z, yawRad: spawn.yaw });
  // A bobbing pointer above the parked bike so it can be found from across the square.
  const marker = createMarker(scene, 'BicycleMarker');
  const bike = {
    id: 'bike', root, steer, rearSpin, frontSpin, crank, pedals, grips, kick, marker,
    state, lean: 0, crankAngle: 0, parkedLean: -0.14, boost: 0,
  };
  syncBikeVisual(bike, 0, false);
  return bike;
}

/** Advance the bike with rider input. stick.y = pedal / brake, stick.x = steer right. */
export function stepBike(bike, dt, stick, collision, dynamicBlockers, boost = false) {
  const s = bike.state;
  const prev = { x: s.x, z: s.z };
  // Eased, so letting go of the boost coasts down to the normal top speed instead of snapping to it.
  bike.boost += ((boost && stick.y > 0.05 ? 1 : 0) - bike.boost) * Math.min(1, dt * 1.6);
  const gain = 1 + (BOOST - 1) * bike.boost;
  evaluateBicycleDriftStep3D(s, {
    dt,
    throttle: stick.y,
    steer: -stick.x, // +1 steers left in the engine model
    brake: Math.abs(stick.y) < 0.05 && Math.abs(s.forwardSpeed) < 0.6 ? 0.4 : 0,
    groundHeightY: standHeight(s.x, s.z),
    ...BIKE_TUNING,
    maxSpeed: BIKE_TUNING.maxSpeed * gain,
    engineAccel: BIKE_TUNING.engineAccel * gain,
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
  bike.crankAngle += (s.forwardSpeed / BIKE_TUNING.wheelRadius) * GEAR * dt;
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
  // Pedals stay level while the crank turns.
  for (const pedal of bike.pedals) pedal.transform.setRotationEuler(-bike.crankAngle, 0, 0);
  bike.kick.isActive = !ridden;
  updateMarker(bike.marker, dt, !ridden, s.x, s.y + 1.75, s.z);
}
