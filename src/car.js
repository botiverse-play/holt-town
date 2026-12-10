// The drivable cars. Motion is the engine's single-track drift model (a car model: see
// src/logic/drive.js); the bodies are assembled from engine primitives, because the engine's vehicle
// kit bakes body and wheels into one mesh and its wheels can neither roll nor steer.
import {
  MeshRenderer,
  PhysicalMaterial3D,
  createBicycleDriftState3D,
  createBoxGeometry,
  createCylinderGeometry,
  evaluateBicycleDriftStep3D,
} from '@holtjs/stage/entity';
import { slopeAttitude, yawPitchRollQuat } from './logic/attitude.js';
import { CAR_FIT, carCircles, parkCar, resolveCar, stepCar } from './logic/drive.js';
import { constrainToDrivable, standHeight, surfaceAt } from './logic/layout.js';
import { createMarker, updateMarker } from './marker.js';

const DEG = Math.PI / 180;
const { wheelbase, track, wheelRadius, length, width } = CAR_FIT;
const SILL = 0.22; // ground clearance
const BODY_H = 0.56;
const DECK = SILL + BODY_H; // top of the lower body
/** Tail lamp glow: running, and with the brake pedal down. */
const TAIL_GLOW = 0.7;
const BRAKE_GLOW = 4.2;
/** The body squats and dives further than the sim's stiff springs say, so it reads from the chase camera. */
const PITCH_SHOWN = 1.7;
const ROLL_SHOWN = 1.35;

/** Body styles: [length, height, centre z] of the glasshouse; `bed` adds an open load bed behind it. */
const STYLES = {
  hatch: { cabin: [2.5, 0.56, -0.42] },
  sedan: { cabin: [1.9, 0.52, -0.12] },
  pickup: { cabin: [1.35, 0.6, 0.18], bed: true },
  van: { cabin: [3.15, 0.98, -0.42] },
};

let kit = null;
function sharedKit() {
  if (kit) return kit;
  kit = {
    glass: new PhysicalMaterial3D({ color: 0x1d2a36, roughness: 0.12, metalness: 0.6 }),
    trim: new PhysicalMaterial3D({ color: 0x23262c, roughness: 0.7, metalness: 0.2 }),
    tyre: new PhysicalMaterial3D({ color: 0x17181b, roughness: 0.92, metalness: 0 }),
    hub: new PhysicalMaterial3D({ color: 0xcfd4dc, roughness: 0.3, metalness: 0.85 }),
    head: new PhysicalMaterial3D({ color: 0xfff4d0, roughness: 0.3, metalness: 0, emissive: 0xfff0c0, emissiveIntensity: 1.4 }),
    tyreGeo: createCylinderGeometry(wheelRadius, wheelRadius, 0.24, 20),
    hubGeo: createCylinderGeometry(wheelRadius * 0.56, wheelRadius * 0.56, 0.26, 12),
    // A bar across the hub: without it a spinning cylinder looks like a standing one.
    spokeGeo: createBoxGeometry(0.27, wheelRadius * 1.02, 0.07),
    lampGeo: createBoxGeometry(0.34, 0.13, 0.06, 0.02),
    bumperGeo: createBoxGeometry(width + 0.04, 0.2, 0.16, 0.05),
    stripGeo: createBoxGeometry(0.02, 0.05, length * 0.8),
  };
  return kit;
}

function part(parent, name, geometry, material, x, y, z) {
  const e = parent.createChild(name);
  e.transform.setPosition(x, y, z);
  const mr = e.addComponent(MeshRenderer);
  mr.geometry = geometry;
  mr.material = material;
  return e;
}

function wheel(parent, name, x, z, k) {
  const steer = parent.createChild(name);
  steer.transform.setPosition(x, wheelRadius, z);
  const spin = steer.createChild('Spin');
  const lay = (e) => e.transform.setRotationEuler(0, 0, Math.PI / 2);
  lay(part(spin, 'Tyre', k.tyreGeo, k.tyre, 0, 0, 0));
  lay(part(spin, 'Hub', k.hubGeo, k.hub, 0, 0, 0));
  part(spin, 'Spoke', k.spokeGeo, k.hub, 0, 0, 0);
  part(spin, 'Spoke', k.spokeGeo, k.hub, 0, 0, 0).transform.setRotationEuler(Math.PI / 2, 0, 0);
  return { steer, spin };
}

/** Build one car from a row of CARS in src/logic/layout.js. */
export function createCar(scene, spec) {
  const k = sharedKit();
  const style = STYLES[spec.style] || STYLES.hatch;
  const paint = new PhysicalMaterial3D({ color: spec.color, roughness: 0.32, metalness: 0.45 });
  // Each car has its own tail lamps: they brighten when that car brakes.
  const tail = new PhysicalMaterial3D({ color: 0xc81e1e, roughness: 0.35, metalness: 0, emissive: 0xc81e1e, emissiveIntensity: TAIL_GLOW });
  const root = scene.createRootEntity(`Car:${spec.id}`);
  // The body leans on its springs; the wheels stay on the road.
  const body = root.createChild('Body');

  part(body, 'Lower', createBoxGeometry(width, BODY_H, length, 0.12), paint, 0, SILL + BODY_H / 2, 0);
  const [cl, ch, cz] = style.cabin;
  const cw = width - 0.2;
  part(body, 'Glass', createBoxGeometry(cw, ch, cl, 0.08), k.glass, 0, DECK + ch / 2 - 0.04, cz);
  part(body, 'Roof', createBoxGeometry(cw + 0.03, 0.09, cl - 0.24, 0.04), paint, 0, DECK + ch - 0.03, cz);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      part(body, 'Pillar', createBoxGeometry(0.09, ch, 0.11), paint, sx * (cw / 2 - 0.03), DECK + ch / 2 - 0.05, cz + sz * (cl / 2 - 0.07));
    }
    // A dark waist line along the flank reads as "car" from far away.
    part(body, 'Strip', k.stripGeo, k.trim, sx * (width / 2 + 0.002), SILL + 0.3, 0);
  }
  if (style.bed) {
    const bedL = length / 2 + (cz - cl / 2) - 0.12;
    const bedZ = -length / 2 + bedL / 2 + 0.06;
    for (const sx of [-1, 1]) part(body, 'BedSide', createBoxGeometry(0.1, 0.3, bedL, 0.03), paint, sx * (width / 2 - 0.06), DECK + 0.13, bedZ);
    part(body, 'Tailgate', createBoxGeometry(width - 0.04, 0.3, 0.1, 0.03), paint, 0, DECK + 0.13, -length / 2 + 0.07);
    part(body, 'BedFloor', createBoxGeometry(width - 0.2, 0.04, bedL), k.trim, 0, DECK + 0.01, bedZ);
  }
  part(body, 'BumperF', k.bumperGeo, k.trim, 0, SILL + 0.12, length / 2 - 0.03);
  part(body, 'BumperR', k.bumperGeo, k.trim, 0, SILL + 0.12, -length / 2 + 0.03);
  for (const sx of [-1, 1]) {
    part(body, 'HeadLamp', k.lampGeo, k.head, sx * (width / 2 - 0.3), SILL + 0.38, length / 2 + 0.005);
    part(body, 'TailLamp', k.lampGeo, tail, sx * (width / 2 - 0.3), SILL + 0.38, -length / 2 - 0.005);
  }

  // +X is the car's left. Front wheels first.
  const wheels = [
    wheel(root, 'WheelFL', track / 2, wheelbase / 2, k),
    wheel(root, 'WheelFR', -track / 2, wheelbase / 2, k),
    wheel(root, 'WheelRL', track / 2, -wheelbase / 2, k),
    wheel(root, 'WheelRR', -track / 2, -wheelbase / 2, k),
  ];

  const state = createBicycleDriftState3D({ x: spec.x, z: spec.z, yawRad: spec.yaw * DEG });
  state.y = standHeight(state.x, state.z);
  const car = {
    id: spec.id,
    root,
    body,
    wheels,
    state,
    tail,
    braking: false,
    drive: { handbrake: 0, condition: undefined, out: { braking: false } },
    marker: createMarker(scene, `CarMarker:${spec.id}`, 1, 22),
    height: DECK + ch,
  };
  syncCarVisual(car, 0, false);
  return car;
}

const groundEnv = (collision, blockers) => ({
  collision,
  blockers,
  groundAt: standHeight,
  surfaceAt,
  constrain: constrainToDrivable,
});

/**
 * Advance a driven car. stick.y = accelerate / brake, then reverse; stick.x = steer right;
 * `handbrake` (0..1) locks the rear wheels.
 */
export function driveCar(car, dt, stick, collision, blockers, handbrake = 0) {
  car.drive.handbrake = handbrake;
  const hits = stepCar(car.state, dt, stick, groundEnv(collision, blockers), evaluateBicycleDriftStep3D, car.drive);
  car.braking = car.drive.out.braking;
  return hits;
}

/** A parked car is still solid: traffic that runs into it shoves it aside instead of passing through. */
export function settleParkedCar(car, collision, blockers) {
  if (resolveCar(car.state, groundEnv(collision, blockers)) > 0) {
    parkCar(car.state);
    car.state.y = standHeight(car.state.x, car.state.z);
  }
}

/** Headlamps and tail lamps of every car: `level` 0 (day) .. 1 (night). */
export function setCarLamps(level) {
  sharedKit().head.emissiveIntensity = 1.4 + 5 * level;
  // Tail lamps are one material per car (each shows its own brake light); syncCarVisual adds this.
  nightGlow = 2.2 * level;
}
let nightGlow = 0;

/** The circles other things collide with while the car stands or drives. */
export function carBlockers(car) {
  return carCircles(car.state.x, car.state.z, car.state.yawRad);
}

/** Write the sim state onto the mesh. */
export function syncCarVisual(car, dt, driven) {
  const s = car.state;
  const lie = slopeAttitude(standHeight, s.x, s.z, s.yawRad, wheelbase, track);
  car.root.transform.setPosition(s.x, lie.y, s.z);
  const q = yawPitchRollQuat(s.yawRad, lie.pitch, lie.roll);
  car.root.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
  // Suspension: roll out of the turn, squat and dive (both from the sim), about the axle line.
  const lean = yawPitchRollQuat(0, s.chassisPitchRad * PITCH_SHOWN, s.chassisRollRad * ROLL_SHOWN);
  car.body.transform.setRotationQuaternion(lean[0], lean[1], lean[2], lean[3]);
  car.wheels.forEach((w, i) => {
    if (i < 2) w.steer.transform.setRotationEuler(0, s.steerAngleRad, 0);
    w.spin.transform.setRotationEuler(s.wheelSpinRad, 0, 0);
  });
  const glow = (driven && car.braking ? BRAKE_GLOW : TAIL_GLOW) + nightGlow;
  if (car.tail.emissiveIntensity !== glow) car.tail.emissiveIntensity = glow;
  updateMarker(car.marker, dt, !driven, s.x, lie.y + car.height + 0.75, s.z);
}
