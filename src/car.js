// The drivable cars. Motion is the engine's single-track drift model (a car model: see
// src/logic/drive.js); the bodies are assembled from engine primitives, because the engine's vehicle
// kit bakes body and wheels into one mesh and its wheels can neither roll nor steer. That also gives
// each car the parts a crash can take off it (see src/wrecks.js): bumpers, mirrors, hood, boot, doors,
// the glass, a wheel; and a lower body divided into panels, which the engine's impact deformation dents.
import {
  MeshRenderer,
  PhysicalMaterial3D,
  createBicycleDriftState3D,
  createBoxGeometry,
  createCylinderGeometry,
  evaluateBicycleDriftStep3D,
} from '@holtjs/stage/entity';
import { deformGeometryByImpact3D, resetDeformedGeometry3D } from '@holtjs/stage/pbr3d';
import { slopeAttitude, yawPitchRollQuat } from './logic/attitude.js';
import { createPanelBox } from './logic/panelbox.js';
import { CAR_CIRCLES, CAR_FIT, parkCar, resolveCar, stepCar } from './logic/drive.js';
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
    lampGeo: createPanelBox(0.34, 0.13, 0.06, 0.02, 0.7),
    bumperGeo: createPanelBox(width + 0.04, 0.2, 0.16, 0.05, 0.7),
    mirrorGeo: createPanelBox(0.2, 0.12, 0.09, 0.02, 0.7),
    seatGeo: createPanelBox(width - 0.5, 0.42, 0.16, 0.05, 0.7),
    // What shows where a panel has come off, and a burnt-out body.
    cavity: new PhysicalMaterial3D({ color: 0x0e0f11, roughness: 0.95, metalness: 0 }),
    shard: new PhysicalMaterial3D({ color: 0x9fb4c4, roughness: 0.2, metalness: 0.3 }),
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

/**
 * A part a crash can take off: the entity on the car, and what the debris needs to stand in for it
 * (its geometry and material, and the half extents of its box).
 */
function detachable(parent, name, size, material, x, y, z, geometry = createPanelBox(size[0], size[1], size[2], Math.min(0.03, Math.min(...size) * 0.4), 0.7)) {
  const entity = part(parent, name, geometry, material, x, y, z);
  return { entity, geometry, material, half: [size[0] / 2, size[1] / 2, size[2] / 2] };
}

function wheel(parent, name, x, z, k) {
  const steer = parent.createChild(name);
  steer.transform.setPosition(x, wheelRadius, z);
  const spin = steer.createChild('Spin');
  const lay = (e) => e.transform.setRotationEuler(0, 0, Math.PI / 2);
  const tyre = part(spin, 'Tyre', k.tyreGeo, k.tyre, 0, 0, 0);
  lay(tyre);
  lay(part(spin, 'Hub', k.hubGeo, k.hub, 0, 0, 0));
  part(spin, 'Spoke', k.spokeGeo, k.hub, 0, 0, 0);
  part(spin, 'Spoke', k.spokeGeo, k.hub, 0, 0, 0).transform.setRotationEuler(Math.PI / 2, 0, 0);
  // `tyre` is what rolls away when a wreck loses the wheel (same shape as `detachable`).
  return { steer, spin, tyre: { entity: tyre, geometry: k.tyreGeo, material: k.tyre, half: [wheelRadius, 0.12, wheelRadius] } };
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

  // The lower body is cut into panels so a crash can dent it anywhere.
  const lower = createPanelBox(width, BODY_H, length, 0.12, 0.3);
  part(body, 'Lower', lower, paint, 0, SILL + BODY_H / 2, 0);
  const [cl, ch, cz] = style.cabin;
  const cw = width - 0.2;
  const front = cz + cl / 2; // where the cabin ends and the hood begins
  const rear = cz - cl / 2;
  const parts = {};
  parts.glass = detachable(body, 'Glass', [cw, ch, cl], k.glass, 0, DECK + ch / 2 - 0.04, cz, createBoxGeometry(cw, ch, cl, 0.08));
  part(body, 'Seats', k.seatGeo, k.cavity, 0, DECK + 0.17, front - Math.min(1.25, cl * 0.6));
  part(body, 'Roof', createPanelBox(cw + 0.03, 0.09, cl - 0.24, 0.04, 0.7), paint, 0, DECK + ch - 0.03, cz);
  // Doors: one a side under the front of the cabin, each over a dark opening.
  const doorL = Math.min(1.35, cl - 0.3);
  const doorZ = front - 0.12 - doorL / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      part(body, 'Pillar', createBoxGeometry(0.09, ch, 0.11), paint, sx * (cw / 2 - 0.03), DECK + ch / 2 - 0.05, cz + sz * (cl / 2 - 0.07));
    }
    // A dark waist line along the flank reads as "car" from far away.
    part(body, 'Strip', k.stripGeo, k.trim, sx * (width / 2 + 0.002), SILL + 0.3, 0);
    const side = sx > 0 ? 'L' : 'R';
    part(body, `DoorGap${side}`, createBoxGeometry(0.02, BODY_H - 0.2, doorL - 0.12), k.cavity, sx * (width / 2 + 0.004), SILL + BODY_H / 2 + 0.02, doorZ);
    parts[`door${side}`] = detachable(body, `Door${side}`, [0.05, BODY_H - 0.12, doorL], paint, sx * (width / 2 + 0.014), SILL + BODY_H / 2 + 0.02, doorZ);
    parts[`mirror${side}`] = detachable(body, `Mirror${side}`, [0.2, 0.12, 0.09], paint, sx * (width / 2 + 0.07), DECK + 0.1, front - 0.16, k.mirrorGeo);
  }
  // Hood: a panel over the front deck, with the engine bay under it.
  const hoodL = length / 2 - 0.12 - front;
  const hoodZ = front + hoodL / 2 + 0.02;
  part(body, 'Bay', createBoxGeometry(width - 0.36, 0.03, hoodL - 0.22), k.cavity, 0, DECK + 0.002, hoodZ);
  parts.hood = detachable(body, 'Hood', [width - 0.16, 0.05, hoodL - 0.06], paint, 0, DECK + 0.012, hoodZ);
  if (style.bed) {
    const bedL = length / 2 + (cz - cl / 2) - 0.12;
    const bedZ = -length / 2 + bedL / 2 + 0.06;
    for (const sx of [-1, 1]) part(body, 'BedSide', createPanelBox(0.1, 0.3, bedL, 0.03, 0.7), paint, sx * (width / 2 - 0.06), DECK + 0.13, bedZ);
    parts.boot = detachable(body, 'Tailgate', [width - 0.04, 0.3, 0.1], paint, 0, DECK + 0.13, -length / 2 + 0.07);
    part(body, 'BedFloor', createBoxGeometry(width - 0.2, 0.04, bedL), k.trim, 0, DECK + 0.01, bedZ);
  } else if (rear + length / 2 > 0.7) {
    // A saloon: a boot lid over the rear deck.
    const bootL = rear + length / 2 - 0.12;
    const bootZ = rear - bootL / 2 - 0.02;
    part(body, 'BootWell', createBoxGeometry(width - 0.36, 0.03, bootL - 0.22), k.cavity, 0, DECK + 0.002, bootZ);
    parts.boot = detachable(body, 'Boot', [width - 0.16, 0.05, bootL - 0.06], paint, 0, DECK + 0.012, bootZ);
  } else {
    // A hatchback or a van: a panel on the tail, between the lamps.
    part(body, 'BootWell', createBoxGeometry(0.72, 0.26, 0.02), k.cavity, 0, SILL + 0.4, -length / 2 - 0.002);
    parts.boot = detachable(body, 'Boot', [0.8, 0.34, 0.05], paint, 0, SILL + 0.4, -length / 2 - 0.012);
  }
  parts.bumperF = detachable(body, 'BumperF', [width + 0.04, 0.2, 0.16], k.trim, 0, SILL + 0.12, length / 2 - 0.03, k.bumperGeo);
  parts.bumperR = detachable(body, 'BumperR', [width + 0.04, 0.2, 0.16], k.trim, 0, SILL + 0.12, -length / 2 + 0.03, k.bumperGeo);
  const lamps = { front: [], rear: [] };
  for (const sx of [-1, 1]) {
    lamps.front.push(part(body, 'HeadLamp', k.lampGeo, k.head, sx * (width / 2 - 0.3), SILL + 0.38, length / 2 + 0.005));
    lamps.rear.push(part(body, 'TailLamp', k.lampGeo, tail, sx * (width / 2 - 0.3), SILL + 0.38, -length / 2 - 0.005));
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
    spec,
    paint,
    lower,
    lowerRest: Float32Array.from(lower.vertices),
    parts,
    lamps,
    /** Extra body attitude of a wreck: it sags onto the corner that lost its wheel. */
    sag: { pitch: 0, roll: 0, drop: 0 },
    /** The latest contact of a driven step: impact speed along the normal, the normal, the car that was hit. */
    contact: { speed: 0, nx: 0, nz: 0, other: null },
    blockers: [0, 1, 2].map(() => ({ x: 0, z: 0, r: 0, car: null })),
    wrecked: false,
    tail,
    braking: false,
    drive: { handbrake: 0, condition: undefined, out: { braking: false }, contact: null },
    marker: createMarker(scene, `CarMarker:${spec.id}`, 1, 22),
    height: DECK + ch,
  };
  car.drive.contact = car.contact;
  for (const b of car.blockers) b.car = car;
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

/** The circles other things collide with while the car stands or drives (the same three objects every call). */
export function carBlockers(car) {
  const { x, z, yawRad } = car.state;
  const fx = Math.sin(yawRad);
  const fz = Math.cos(yawRad);
  for (let i = 0; i < CAR_CIRCLES.length; i++) {
    const b = car.blockers[i];
    b.x = x + fx * CAR_CIRCLES[i][0];
    b.z = z + fz * CAR_CIRCLES[i][0];
    b.r = CAR_CIRCLES[i][1];
  }
  return car.blockers;
}

/** The point on the body's outline that a contact normal (car frame: left, forward) struck, into `out` = [x, y, z]. */
export function carContactPoint(left, forward, out) {
  const dl = -left;
  const df = -forward;
  const reach = Math.min(width / 2 / Math.max(1e-3, Math.abs(dl)), length / 2 / Math.max(1e-3, Math.abs(df)));
  out[0] = dl * reach;
  out[1] = 0;
  out[2] = df * reach;
  return out;
}

const DENT_POINT = [0, 0, 0];
const DENT_DIR = [0, 0, 0];
const DENT = { localPoint: DENT_POINT, localDirection: DENT_DIR, radius: 1, depth: 0.1, maxDisplacement: 0.5 };

/**
 * Dent the lower body where a contact with normal (left, forward) in the car's frame struck it,
 * `depth` metres deep. `spread` (-1..1) moves the dent along the struck face so repeated hits differ.
 */
export function dentCar(car, left, forward, depth, spread = 0) {
  carContactPoint(left, forward, DENT_POINT);
  // Along the face: across the car for a hit on the nose or tail, along it for a hit on the flank.
  if (Math.abs(forward) >= Math.abs(left)) DENT_POINT[0] += spread * width * 0.3;
  else DENT_POINT[2] += spread * length * 0.2;
  DENT_POINT[1] = spread * 0.1;
  DENT_DIR[0] = left;
  DENT_DIR[1] = -0.15;
  DENT_DIR[2] = forward;
  DENT.radius = 0.75 + depth * 1.6;
  DENT.depth = depth;
  return deformGeometryByImpact3D(car.lower, DENT);
}

/** Take a part off the car (it stops being drawn there). Returns the part, or null if it is already gone. */
export function removeCarPart(car, name) {
  const p = name === 'wheel' ? null : car.parts[name];
  if (!p || !p.entity.isActive) return null;
  p.entity.isActive = false;
  return p;
}

/** Make a car new again at its spawn point: every part back, dents out, paint and lamps restored. */
export function restoreCar(car) {
  const s = car.state;
  s.x = car.spec.x;
  s.z = car.spec.z;
  s.yawRad = car.spec.yaw * DEG;
  s.steerAngleRad = 0;
  s.chassisPitchRad = 0;
  s.chassisRollRad = 0;
  parkCar(s);
  s.y = standHeight(s.x, s.z);
  for (const name in car.parts) car.parts[name].entity.isActive = true;
  for (const w of car.wheels) w.steer.isActive = true;
  for (const lamp of car.lamps.front) lamp.isActive = true;
  for (const lamp of car.lamps.rear) lamp.isActive = true;
  // The engine puts the positions back and recomputes the normals; the body's own rounded normals are
  // a little different from those, so the whole pristine buffer goes back in afterwards.
  resetDeformedGeometry3D(car.lower);
  car.lower.vertices.set(car.lowerRest);
  car.lower.version++;
  car.paint.color = car.spec.color;
  car.paint.roughness = 0.32;
  car.paint.metalness = 0.45;
  car.sag.pitch = 0;
  car.sag.roll = 0;
  car.sag.drop = 0;
  car.drive.condition = undefined;
  car.wrecked = false;
  car.braking = false;
}

/** Write the sim state onto the mesh. */
export function syncCarVisual(car, dt, driven) {
  const s = car.state;
  const lie = slopeAttitude(standHeight, s.x, s.z, s.yawRad, wheelbase, track);
  car.root.transform.setPosition(s.x, lie.y, s.z);
  const q = yawPitchRollQuat(s.yawRad, lie.pitch, lie.roll);
  car.root.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
  // Suspension: roll out of the turn, squat and dive (both from the sim), about the axle line.
  const lean = yawPitchRollQuat(0, s.chassisPitchRad * PITCH_SHOWN + car.sag.pitch, s.chassisRollRad * ROLL_SHOWN + car.sag.roll);
  car.body.transform.setPosition(0, -car.sag.drop, 0);
  car.body.transform.setRotationQuaternion(lean[0], lean[1], lean[2], lean[3]);
  car.wheels.forEach((w, i) => {
    if (i < 2) w.steer.transform.setRotationEuler(0, s.steerAngleRad, 0);
    w.spin.transform.setRotationEuler(s.wheelSpinRad, 0, 0);
  });
  const glow = (driven && car.braking ? BRAKE_GLOW : TAIL_GLOW) + nightGlow;
  if (car.tail.emissiveIntensity !== glow) car.tail.emissiveIntensity = glow;
  updateMarker(car.marker, dt, !driven && !car.wrecked, s.x, lie.y + car.height + 0.75, s.z);
}
