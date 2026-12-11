// The flyable rescue helicopter, moved by the engine's rotorcraft model (see src/logic/flight.js).
// The layout table places the kit's helicopter on the helipad, but the kit bakes the whole machine
// into one mesh: nothing on it can turn or come off. So, like the cars (src/car.js), it is assembled
// here from engine primitives to the kit's measurements and in the kit's colours: a fuselage cut into
// panels that a knock dents, rotors that turn on their own entities, and the parts a crash takes off
// it (see src/wrecks.js) - the skids, the doors, the windscreen, the tail rotor, the main blades.
import {
  MeshRenderer,
  PhysicalMaterial3D,
  createBoxGeometry,
  createCylinderGeometry,
  createHelicopterFlightState3D,
  evaluateHelicopterFlightStep3D,
} from '@holtjs/stage/entity';
import { deformGeometryByImpact3D, resetDeformedGeometry3D } from '@holtjs/stage/pbr3d';
import { yawPitchRollQuat } from './logic/attitude.js';
import { heliSag } from './logic/damage.js';
import { HELI, HELI_TUNING, ROTOR, SOUND_HELI, heliSpeed, parkHeli, rotorPowerAfter, spinRotor, stepHeli, surfaceUnder } from './logic/flight.js';
import { createPanelBox, mergeGeometry } from './logic/panelbox.js';
import { createMarker, updateMarker } from './marker.js';

/** The kit's rescue colours, used when the placed piece does not bring its materials (tests). */
const KIT_HULL = { color: [0.18, 0.24, 0.34], roughness: 0.36, metalness: 0.56 };
const KIT_ACCENT = { color: [0.24, 0.88, 0.98], roughness: 0.3, metalness: 0.2 };

/**
 * The machine in metres, in its own frame: origin on the ground under the mast, +Z the nose, +X its
 * left. Centres and sizes are the kit's (preset 'rescue-helicopter' at the scale the layout gives it).
 */
const FUSELAGE = { at: [0, 1.276, 0.16], size: [1.84, 1.336, 3.256] };
const NOSE = { at: [0, 0.912, 2.072], size: [1.36, 0.728, 0.64] };
const COWL = { at: [0, 2.098, -0.08], size: [1.12, 0.548, 2.22] };
const BOOM = { at: [0, 1.52, -2.59], size: [0.44, 0.42, 2.96] };
const FIN = { at: [0, 2.068, -3.922], size: [0.152, 1.4, 0.6] };
const TAILPLANE = { at: [0, 1.52, -3.404], size: [1.36, 0.104, 0.34] };
const WINDSCREEN = { at: [0, 1.428, 1.554], size: [1.64, 0.912, 0.84] };
const DOOR = { y: 1.4, z: 0.16, size: [0.07, 0.62, 1.0] };
const SKID = { x: 0.84, y: 0.084, z: 0.08, size: [0.144, 0.144, 3.4], strutX: 0.72, strutY: 0.36, strutZ: [-0.56, 0.6], strut: [0.12, 0.52, 0.12] };
const MAST = { y0: 2.372, y1: 2.858, r: 0.14 };
const HUB = { y0: 2.858, y1: 3.07, r0: 0.26, r1: 0.136 };
const BLADE = { y: 2.99, size: [3.4, 0.064, 0.312], reach: 1.9 };
const TAIL_ROTOR = { at: [0.144, 2.28, -4.0], blade: [0.08, 0.92, 0.136] };
/** Height of the machine, skids to hub (m). */
const TOP = HUB.y1;

/**
 * What of it is solid to someone on foot, a pellet and the crosshair's ray: boxes in its own frame,
 * [x, z, half width, half length, underside, top]. (The skids lie under the edge of the fuselage:
 * nothing can reach them from outside, so they are not in the list.)
 */
const SOLID = [
  [FUSELAGE.at[0], FUSELAGE.at[2], FUSELAGE.size[0] / 2, FUSELAGE.size[2] / 2, 0.55, FUSELAGE.at[1] + FUSELAGE.size[1] / 2],
  [NOSE.at[0], NOSE.at[2], NOSE.size[0] / 2, NOSE.size[2] / 2, 0.5, NOSE.at[1] + NOSE.size[1] / 2],
  [COWL.at[0], COWL.at[2], COWL.size[0] / 2, COWL.size[2] / 2, 0.55, COWL.at[1] + COWL.size[1] / 2],
  [BOOM.at[0], BOOM.at[2], BOOM.size[0] / 2, BOOM.size[2] / 2, BOOM.at[1] - BOOM.size[1] / 2, BOOM.at[1] + BOOM.size[1] / 2],
  [FIN.at[0], FIN.at[2], FIN.size[0] / 2, FIN.size[2] / 2, FIN.at[1] - FIN.size[1] / 2, FIN.at[1] + FIN.size[1] / 2],
];

function part(parent, name, geometry, material, x, y, z) {
  const e = parent.createChild(name);
  e.transform.setPosition(x, y, z);
  const mr = e.addComponent(MeshRenderer);
  mr.geometry = geometry;
  mr.material = material;
  return e;
}

/** A part a crash can take off: the same shape of record as `detachable` in src/car.js. */
function detachable(parent, name, half, geometry, material, x, y, z) {
  return { entity: part(parent, name, geometry, material, x, y, z), geometry, material, half };
}

const boxOf = (b, radius = 0.05) => createPanelBox(b.size[0], b.size[1], b.size[2], Math.min(radius, Math.min(...b.size) * 0.4), 0.9);

/**
 * `placed` is the operable piece from the world builder: { entity, comp, piece, y }. The kit's own
 * mesh is switched off; its materials give the colours.
 */
export function createHeli(scene, placed, collision) {
  const { piece } = placed;
  if (placed.entity) placed.entity.isActive = false;
  const kitHull = placed.comp?.primaryMaterial ?? KIT_HULL;
  // The hull paint is this machine's own (a wreck is burnt black); the accent is the kit's, shared with the pad.
  const fresh = { color: kitHull.color, roughness: kitHull.roughness ?? KIT_HULL.roughness, metalness: kitHull.metalness ?? KIT_HULL.metalness };
  const paint = new PhysicalMaterial3D(fresh);
  const accent = placed.comp?.accentMaterial ?? new PhysicalMaterial3D(KIT_ACCENT);
  const glass = new PhysicalMaterial3D({ color: accent.color, roughness: 0.1, metalness: 0.55 });
  const trim = new PhysicalMaterial3D({ color: 0x23262c, roughness: 0.7, metalness: 0.3 });
  const cavity = new PhysicalMaterial3D({ color: 0x0e0f11, roughness: 0.95, metalness: 0 });

  const root = scene.createRootEntity('Heli');
  // The body leans when a skid is gone; the root carries the flight attitude.
  const body = root.createChild('Body');

  // The fuselage is cut into panels so a knock can dent it anywhere.
  const fuselage = createPanelBox(FUSELAGE.size[0], FUSELAGE.size[1], FUSELAGE.size[2], 0.3, 0.3);
  part(body, 'Fuselage', fuselage, paint, ...FUSELAGE.at);
  // Everything else painted that never comes off is one shape: one thing to draw.
  part(body, 'Airframe', mergeGeometry([NOSE, COWL, BOOM, FIN, TAILPLANE].map((b) => ({ geometry: boxOf(b), at: b.at }))), paint, 0, 0, 0);
  // Dark: the mast, and what shows where the windscreen and the doors were.
  const hx = FUSELAGE.size[0] / 2;
  part(body, 'Dark', mergeGeometry([
    { geometry: createCylinderGeometry(MAST.r, MAST.r, MAST.y1 - MAST.y0, 12), at: [0, (MAST.y0 + MAST.y1) / 2, 0] },
    { geometry: createBoxGeometry(WINDSCREEN.size[0] - 0.3, WINDSCREEN.size[1] - 0.3, 0.03), at: [0, WINDSCREEN.at[1], FUSELAGE.at[2] + FUSELAGE.size[2] / 2 + 0.004] },
    ...[-1, 1].map((sx) => ({ geometry: createBoxGeometry(0.02, DOOR.size[1] - 0.1, DOOR.size[2] - 0.12), at: [sx * (hx + 0.004), DOOR.y, DOOR.z] })),
  ]), cavity, 0, 0, 0);
  // The lamp under the nose, in the accent colour as the kit has it.
  part(body, 'Lamp', createCylinderGeometry(0.18, 0.18, 0.28, 12), accent, 0, 0.44, 2.22);

  const parts = {};
  parts.glass = detachable(body, 'Windscreen', WINDSCREEN.size.map((v) => v / 2), createBoxGeometry(...WINDSCREEN.size, 0.12), glass, ...WINDSCREEN.at);
  const doorGeo = boxOf(DOOR, 0.03);
  const skidGeo = (sx) => mergeGeometry([
    { geometry: createPanelBox(...SKID.size, 0.06, 0.9), at: [0, 0, 0] },
    ...SKID.strutZ.map((z) => ({ geometry: createBoxGeometry(...SKID.strut), at: [sx * (SKID.strutX - SKID.x), SKID.strutY - SKID.y, z - SKID.z] })),
  ]);
  for (const sx of [-1, 1]) {
    const side = sx > 0 ? 'L' : 'R';
    parts[`door${side}`] = detachable(body, `Door${side}`, DOOR.size.map((v) => v / 2), doorGeo, accent, sx * (hx + 0.02), DOOR.y, DOOR.z);
    parts[`skid${side}`] = detachable(body, `Skid${side}`, [SKID.size[0] / 2, SKID.strutY, SKID.size[2] / 2], skidGeo(sx), trim, sx * SKID.x, SKID.y, SKID.z);
  }

  // The main rotor: a hub and four blades on one entity that turns about the mast.
  const rotor = body.createChild('Rotor');
  part(rotor, 'Hub', createCylinderGeometry(HUB.r1, HUB.r0, HUB.y1 - HUB.y0, 12), accent, 0, (HUB.y0 + HUB.y1) / 2, 0);
  const bladeGeo = createBoxGeometry(...BLADE.size, 0.02);
  ['A', 'B', 'C', 'D'].forEach((name, i) => {
    // Opposite blades first (A and B face each other), so a rotor that has lost one is plainly lopsided.
    const a = [0, Math.PI, Math.PI / 2, -Math.PI / 2][i];
    const p = detachable(rotor, `Blade${name}`, BLADE.size.map((v) => v / 2), bladeGeo, accent, Math.cos(a) * BLADE.reach, BLADE.y, -Math.sin(a) * BLADE.reach);
    p.entity.transform.setRotationEuler(0, a, 0);
    parts[`blade${name}`] = p;
  });
  // The tail rotor: two crossed blades on the left of the fin, turning about the axis across the machine.
  const tb = createBoxGeometry(...TAIL_ROTOR.blade);
  const tailGeo = mergeGeometry([{ geometry: tb, at: [0, 0, 0] }, { geometry: tb, at: [0, 0, 0], turn: ['x', Math.PI / 2] }]);
  parts.tailRotor = detachable(body, 'TailRotor', [TAIL_ROTOR.blade[0] / 2, TAIL_ROTOR.blade[1] / 2, TAIL_ROTOR.blade[1] / 2], tailGeo, accent, ...TAIL_ROTOR.at);

  const state = createHelicopterFlightState3D({ x: piece.x, y: placed.y, z: piece.z, yawRad: piece.yaw, isGrounded: true });
  const heli = {
    id: 'heli',
    root,
    body,
    rotor,
    parts,
    paint,
    fresh,
    fuselage,
    fuselageRest: Float32Array.from(fuselage.vertices),
    state,
    collision,
    surface: surfaceUnder(state.x, state.z, state.y, collision.query(state.x, state.z, HELI.radius + 1)),
    height: 0,
    /** Where the rotors are in their turn (rad), and how hard they are driven (0..1). */
    rotorAngle: 0.38,
    tailAngle: 0,
    rotorPower: 0,
    marker: createMarker(scene, 'HeliMarker', 1.6, 60),
    topY: TOP,
    home: { x: piece.x, y: placed.y, z: piece.z, yaw: piece.yaw },
    /** What damage has done to it (src/logic/damage.js heliCondition), and whether it is a wreck. */
    condition: SOUND_HELI,
    wrecked: false,
    /** How far a wreck has keeled over (0..1). */
    keel: 0,
    /** How it sits with a skid gone (eased towards heliSag). */
    sag: { roll: 0, drop: 0 },
    /** The hardest knock of the latest flown step: wall impact speed and normal, touchdown speed (m/s). */
    contact: { impact: 0, nx: 0, nz: 0, landing: 0 },
    solid: SOLID.map(() => ({ kind: 'box', x: 0, z: 0, hx: 0, hz: 0, yaw: 0, r: 0, bottom: 0, top: 0, heli: true })),
  };
  syncHeliVisual(heli, 0, false);
  return heli;
}

/** Advance the flown helicopter. `input` is { climb, forward, turn, bank }; `obstacles` are extra colliders. */
export function flyHeli(heli, dt, input, obstacles) {
  const out = stepHeli(heli.state, dt, input, { collision: heli.collision, obstacles }, evaluateHelicopterFlightStep3D, HELI_TUNING, heli.condition);
  heli.surface = out.surface;
  heli.height = out.height;
  heli.contact.impact = out.impact;
  heli.contact.nx = out.nx;
  heli.contact.nz = out.nz;
  heli.contact.landing = out.landing;
  return out;
}

/** What the mount state machine needs to know. */
export function heliStatus(heli) {
  const s = heli.state;
  return {
    speed: Math.max(heliSpeed(s), Math.abs(s.vy)),
    grounded: s.isGrounded,
    landable: heli.surface.landable,
    onDeck: heli.surface.kind === 'deck',
  };
}

export function shutDownHeli(heli) {
  parkHeli(heli.state);
}

const DENT_POINT = [0, 0, 0];
const DENT_DIR = [0, 0, 0];
const DENT = { localPoint: DENT_POINT, localDirection: DENT_DIR, radius: 1, depth: 0.1, maxDisplacement: 0.5 };

/**
 * Dent the fuselage `depth` metres deep. A wall strike gives the contact normal in the machine's own
 * frame (`left`, `forward`: it points from the wall to the machine); a hard landing gives neither, and
 * the belly is pushed up. `spread` (-1..1) moves the dent about so repeated knocks differ.
 */
export function dentHeli(heli, left, forward, depth, spread = 0) {
  const [w, h, l] = FUSELAGE.size;
  if (left === 0 && forward === 0) {
    DENT_POINT[0] = spread * w * 0.3;
    DENT_POINT[1] = -h / 2;
    DENT_POINT[2] = spread * l * 0.25;
    DENT_DIR[0] = 0;
    DENT_DIR[1] = 1;
    DENT_DIR[2] = 0;
  } else {
    const reach = Math.min(w / 2 / Math.max(1e-3, Math.abs(left)), l / 2 / Math.max(1e-3, Math.abs(forward)));
    DENT_POINT[0] = -left * reach;
    DENT_POINT[1] = spread * 0.25;
    DENT_POINT[2] = -forward * reach;
    if (Math.abs(forward) >= Math.abs(left)) DENT_POINT[0] += spread * w * 0.3;
    else DENT_POINT[2] += spread * l * 0.2;
    DENT_DIR[0] = left;
    DENT_DIR[1] = -0.1;
    DENT_DIR[2] = forward;
  }
  DENT.radius = 0.7 + depth * 1.6;
  DENT.depth = depth;
  return deformGeometryByImpact3D(heli.fuselage, DENT);
}

/** Take a part off (it stops being drawn there). Returns the part, or null if it is already gone. */
export function removeHeliPart(heli, name) {
  const p = heli.parts[name];
  if (!p || !p.entity.isActive) return null;
  p.entity.isActive = false;
  return p;
}

/** Whether the named part is still on it. */
export const heliHas = (heli, name) => heli.parts[name].entity.isActive;

/** A fresh helicopter back on its pad: every part on, dents out, paint as new. */
export function restoreHeli(heli) {
  const s = heli.state;
  s.x = heli.home.x;
  s.y = heli.home.y;
  s.z = heli.home.z;
  s.yawRad = heli.home.yaw;
  s.isGrounded = true;
  parkHeli(s);
  heli.surface = surfaceUnder(s.x, s.z, s.y, heli.collision.query(s.x, s.z, HELI.radius + 1));
  heli.height = 0;
  heli.condition = SOUND_HELI;
  heli.wrecked = false;
  heli.keel = 0;
  heli.rotorPower = 0;
  heli.sag.roll = 0;
  heli.sag.drop = 0;
  for (const name in heli.parts) heli.parts[name].entity.isActive = true;
  // As for a car's body (restoreCar): positions back by the engine, then the pristine buffer for the normals.
  resetDeformedGeometry3D(heli.fuselage);
  heli.fuselage.vertices.set(heli.fuselageRest);
  heli.fuselage.version++;
  heli.paint.color = heli.fresh.color;
  heli.paint.roughness = heli.fresh.roughness;
  heli.paint.metalness = heli.fresh.metalness;
}

/** Radius other vehicles on the ground keep from a parked helicopter (m). */
export const HELI_GROUND_RADIUS = 2;

/**
 * The machine as what someone on foot walks into and stands on, and what stops a pellet and the
 * crosshair's ray: its real outline (fuselage, nose, engine cowl, tail boom, fin) as boxes that say
 * where their underside is. The same objects every call.
 */
export function heliColliders(heli) {
  const s = heli.state;
  const sin = Math.sin(s.yawRad);
  const cos = Math.cos(s.yawRad);
  for (let i = 0; i < SOLID.length; i++) {
    const [lx, lz, hx, hz, bottom, top] = SOLID[i];
    const c = heli.solid[i];
    c.x = s.x + lx * cos + lz * sin;
    c.z = s.z - lx * sin + lz * cos;
    c.hx = hx;
    c.hz = hz;
    c.yaw = s.yawRad;
    c.r = Math.hypot(hx, hz);
    c.bottom = s.y + bottom - heli.sag.drop;
    c.top = s.y + top - heli.sag.drop;
  }
  return heli.solid;
}

/** A helicopter parked in the street is still solid: traffic that runs into it shoves it aside. */
export function settleParkedHeli(heli, blockers) {
  const s = heli.state;
  if (heli.surface.kind !== 'ground') return;
  for (const b of blockers) {
    const d = Math.hypot(s.x - b.x, s.z - b.z);
    const min = b.r + HELI_GROUND_RADIUS;
    if (d >= min || d < 1e-4) continue;
    const [x, z] = heli.collision.resolve(b.x + ((s.x - b.x) / d) * min, b.z + ((s.z - b.z) / d) * min, HELI_GROUND_RADIUS);
    s.x = x;
    s.z = z;
  }
}

/** Write the sim state onto the machine; turn the rotors while flown and let them run down after. */
export function syncHeliVisual(heli, dt, flown) {
  const s = heli.state;
  heli.root.transform.setPosition(s.x, s.y, s.z);
  // A wreck on the ground pitches onto its nose a little (and lies over on the skid it has left: the sag).
  const keel = heli.wrecked && s.isGrounded ? 1 : 0;
  heli.keel += (keel - heli.keel) * Math.min(1, dt * 4);
  const q = yawPitchRollQuat(s.yawRad, s.forwardTiltRad + heli.keel * 0.1, s.rightBankRad);
  heli.root.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);
  // On the ground it sits on what skids it has left; in the air it hangs level under the rotor.
  const sag = s.isGrounded ? heliSag(!heliHas(heli, 'skidL'), !heliHas(heli, 'skidR')) : heliSag(false, false);
  const ease = Math.min(1, dt * 6);
  heli.sag.roll += (sag.roll - heli.sag.roll) * ease;
  heli.sag.drop += (sag.drop - heli.sag.drop) * ease;
  const lean = yawPitchRollQuat(0, 0, heli.sag.roll);
  heli.body.transform.setPosition(0, -heli.sag.drop, 0);
  heli.body.transform.setRotationQuaternion(lean[0], lean[1], lean[2], lean[3]);

  heli.rotorPower = rotorPowerAfter(heli.rotorPower, dt, flown, s.isGrounded, heli.wrecked);
  heli.rotorAngle = spinRotor(heli.rotorAngle, heli.rotorPower, dt);
  heli.tailAngle = spinRotor(heli.tailAngle, heli.rotorPower, dt, ROTOR.tailRatio);
  heli.rotor.transform.setRotationEuler(0, heli.rotorAngle, 0);
  heli.parts.tailRotor.entity.transform.setRotationEuler(heli.tailAngle, 0, 0);
  updateMarker(heli.marker, dt, !flown && !heli.wrecked, s.x, s.y + heli.topY + 1.3, s.z);
}
