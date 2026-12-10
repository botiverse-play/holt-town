// The flyable rescue helicopter: the kit piece placed on the helipad by the layout table, moved by
// the engine's rotorcraft model (see src/logic/flight.js). The kit has no moving parts; its main
// rotor is turned the only way the kit offers, by regenerating the mesh at a new blade angle.
import { createHelicopterFlightState3D, evaluateHelicopterFlightStep3D } from '@holtjs/stage/entity';
import { yawPitchRollQuat } from './logic/attitude.js';
import { HELI, HELI_TUNING, SOUND_HELI, heliSpeed, parkHeli, stepHeli, surfaceUnder } from './logic/flight.js';
import { createMarker, updateMarker } from './marker.js';

const RAD_TO_DEG = 180 / Math.PI;
/** Blade speed shown at full power (rad/s): slow enough not to strobe at 60 frames a second. */
const ROTOR_VISUAL_RATE = 17;

/** `placed` is the operable piece from the world builder: { entity, comp, piece, y }. */
export function createHeli(scene, placed, collision) {
  const { entity, comp, piece } = placed;
  const state = createHelicopterFlightState3D({ x: piece.x, y: placed.y, z: piece.z, yawRad: piece.yaw, isGrounded: true });
  const heli = {
    id: 'heli',
    entity,
    comp,
    state,
    collision,
    surface: surfaceUnder(state.x, state.z, state.y, collision.query(state.x, state.z, HELI.radius + 1)),
    height: 0,
    rotorAngle: (comp.phaseDeg || 22) / RAD_TO_DEG,
    rotorPower: 0,
    marker: createMarker(scene, 'HeliMarker', 1.6, 60),
    topY: comp.describeShape({ space: 'world' }).size[1],
    home: { x: piece.x, y: placed.y, z: piece.z, yaw: piece.yaw },
    /** What damage has done to it (src/logic/damage.js heliCondition), and whether it is a wreck. */
    condition: SOUND_HELI,
    wrecked: false,
    /** How far a wreck has keeled over (0..1). */
    keel: 0,
    /** The hardest knock of the latest flown step: wall impact speed and normal, touchdown speed (m/s). */
    contact: { impact: 0, nx: 0, nz: 0, landing: 0 },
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

/** A fresh helicopter back on its pad. */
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
}

/** Radius other things on the ground keep from a parked helicopter (m). */
export const HELI_GROUND_RADIUS = 2;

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

/** Write the sim state onto the kit piece; spin the rotor up while flown and let it run down after. */
export function syncHeliVisual(heli, dt, flown) {
  const s = heli.state;
  heli.entity.transform.setPosition(s.x, s.y, s.z);
  // A wreck on the ground keels over onto one skid.
  const keel = heli.wrecked && s.isGrounded ? 1 : 0;
  heli.keel += (keel - heli.keel) * Math.min(1, dt * 4);
  const q = yawPitchRollQuat(s.yawRad, s.forwardTiltRad + heli.keel * 0.1, s.rightBankRad + heli.keel * 0.3);
  heli.entity.transform.setRotationQuaternion(q[0], q[1], q[2], q[3]);

  const target = flown && !heli.wrecked ? (s.isGrounded ? 0.6 : 1) : 0;
  heli.rotorPower += (target - heli.rotorPower) * Math.min(1, dt * (flown ? 1.6 : 0.5));
  if (heli.rotorPower > 0.01) {
    heli.rotorAngle = (heli.rotorAngle + ROTOR_VISUAL_RATE * heli.rotorPower * dt) % (Math.PI * 2);
    heli.comp.rebuild({ phaseDeg: heli.rotorAngle * RAD_TO_DEG });
  }
  updateMarker(heli.marker, dt, !flown && !heli.wrecked, s.x, s.y + heli.topY + 1.3, s.z);
}
