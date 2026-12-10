// Chibi townsfolk built from engine primitives: capsule body, sphere head with a composed face
// (FacialDecalComposer3D), hair, clothes. Used for the player and for pedestrians.
import {
  FacialDecalComposer3D,
  MeshRenderer,
  PhysicalMaterial3D,
  createCapsuleGeometry,
  createConeGeometry,
  createCylinderGeometry,
  createSphereGeometry,
} from '@holtjs/stage/entity';

// Shared geometry (one upload each, reused by every character).
const GEO = {
  torso: createCapsuleGeometry(0.2, 0.24, 8, 16),
  hem: createConeGeometry(0.29, 0.34, 16),
  head: createSphereGeometry(0.31, 28, 20),
  hair: createSphereGeometry(0.325, 20, 14),
  bun: createSphereGeometry(0.13, 12, 10),
  limb: createCapsuleGeometry(0.075, 0.2, 6, 10),
  hand: createSphereGeometry(0.075, 10, 8),
  shoe: createCapsuleGeometry(0.075, 0.1, 6, 10),
  brim: createCylinderGeometry(0.4, 0.42, 0.04, 20),
  cap: createCylinderGeometry(0.2, 0.3, 0.16, 18),
  pack: createCapsuleGeometry(0.13, 0.16, 6, 12),
};

export const LOOKS = [
  { shirt: 0xe0564a, pants: 0x2f3e5c, hair: 0x3b2a20, eyes: 'happy-arc', mouth: 'smile', hat: 'none', bun: true },
  { shirt: 0x3f8f6b, pants: 0x4a3b2f, hair: 0x1f1f24, eyes: 'neutral', mouth: 'calm-line', hat: 'straw' },
  { shirt: 0xf2b441, pants: 0x35506b, hair: 0x6b3f22, eyes: 'calm-focused', mouth: 'cat-omega', hat: 'none' },
  { shirt: 0x6a6fd1, pants: 0x2b2b33, hair: 0xc9b38a, eyes: 'smug-half', mouth: 'smirk', hat: 'cap', bun: true },
  { shirt: 0xd86aa0, pants: 0x574b73, hair: 0x2a1d17, eyes: 'starry-eyed', mouth: 'grin-teeth', hat: 'none', bun: true },
  { shirt: 0x4aa3c7, pants: 0x3a3f46, hair: 0x7a4a2a, eyes: 'neutral', mouth: 'whistle-u', hat: 'straw' },
];

export const PLAYER_LOOK = {
  shirt: 0xf26b3a, pants: 0x24415f, hair: 0x4a2f1f, eyes: 'happy-arc', mouth: 'smile', hat: 'cap', hatColor: 0xf5d04c,
  pack: 0x3f7d5a, eyeRgb: [64, 120, 210],
};

function mesh(entity, geometry, material, castShadow = true) {
  const mr = entity.addComponent(MeshRenderer);
  mr.geometry = geometry;
  mr.material = material;
  mr.castShadow = castShadow;
  return mr;
}

function mat(color, roughness = 0.66) {
  return new PhysicalMaterial3D({ color, roughness, metalness: 0.02, cullMode: 'back' });
}

/**
 * Build a chibi under `parent` (an Entity) or as a scene root. Feet at y = 0, facing +Z, ~1.35 m tall.
 * Returns the pivots the animation needs.
 */
export function buildChibi(scene, name, look, { parent = null, faceSize = 128, blink = true } = {}) {
  const root = parent ? parent.createChild(name) : scene.createRootEntity(name);
  const shirt = mat(look.shirt);
  const pants = mat(look.pants, 0.74);
  const skin = mat(0xf6d3bd, 0.6);
  const hairMat = mat(look.hair, 0.55);
  const shoeMat = mat(0x2a2522, 0.5);

  const body = root.createChild('Body');
  body.transform.setPosition(0, 0.66, 0);

  const torso = body.createChild('Torso');
  mesh(torso, GEO.torso, shirt);
  const hem = body.createChild('Hem');
  hem.transform.setPosition(0, -0.16, 0);
  mesh(hem, GEO.hem, shirt);

  const head = body.createChild('Head');
  head.transform.setPosition(0, 0.46, 0.01);
  const headMat = new PhysicalMaterial3D({ color: 0xffffff, roughness: 0.6, metalness: 0, cullMode: 'back' });
  mesh(head, GEO.head, headMat);
  const face = head.addComponent(FacialDecalComposer3D).configure({
    size: faceSize,
    targetMaterial: headMat,
    skinRgb: [246, 214, 194],
    eyeRgb: look.eyeRgb || [86, 70, 58],
    eyes: look.eyes,
    brows: 'relaxed',
    mouth: look.mouth,
    blush: 'peach-oval',
    autoBlink: blink,
  });

  const hair = head.createChild('Hair');
  hair.transform.setPosition(0, 0.07, -0.06);
  hair.transform.setScale(1.02, 0.95, 1.0);
  mesh(hair, GEO.hair, hairMat);
  if (look.bun) {
    const bun = head.createChild('Bun');
    bun.transform.setPosition(0, 0.2, -0.26);
    mesh(bun, GEO.bun, hairMat);
  }
  if (look.hat === 'straw') {
    const hatMat = mat(look.hatColor || 0xe6cf8f, 0.8);
    const brim = head.createChild('HatBrim');
    brim.transform.setPosition(0, 0.24, -0.02);
    mesh(brim, GEO.brim, hatMat);
    const crown = head.createChild('HatCrown');
    crown.transform.setPosition(0, 0.32, -0.02);
    mesh(crown, GEO.cap, hatMat);
  } else if (look.hat === 'cap') {
    const hatMat = mat(look.hatColor || 0x2f5d8a, 0.7);
    const crown = head.createChild('CapCrown');
    crown.transform.setPosition(0, 0.27, -0.03);
    crown.transform.setScale(1.12, 1, 1.12);
    mesh(crown, GEO.cap, hatMat);
    const visor = head.createChild('CapVisor');
    visor.transform.setPosition(0, 0.21, 0.22);
    visor.transform.setScale(0.5, 0.6, 0.42);
    mesh(visor, GEO.brim, hatMat);
  }
  if (look.pack) {
    const pack = body.createChild('Backpack');
    pack.transform.setPosition(0, 0.04, -0.24);
    mesh(pack, GEO.pack, mat(look.pack, 0.7));
  }

  const arm = (side) => {
    const shoulder = body.createChild(side < 0 ? 'ShoulderL' : 'ShoulderR');
    shoulder.transform.setPosition(side * 0.27, 0.17, 0);
    const upper = shoulder.createChild('Arm');
    upper.transform.setPosition(0, -0.15, 0);
    mesh(upper, GEO.limb, shirt);
    const hand = shoulder.createChild('Hand');
    hand.transform.setPosition(0, -0.33, 0);
    mesh(hand, GEO.hand, skin, false);
    return shoulder;
  };
  const leg = (side) => {
    const hip = body.createChild(side < 0 ? 'HipL' : 'HipR');
    hip.transform.setPosition(side * 0.11, -0.3, 0);
    const thigh = hip.createChild('Leg');
    thigh.transform.setPosition(0, -0.16, 0);
    mesh(thigh, GEO.limb, pants);
    const shoe = hip.createChild('Shoe');
    shoe.transform.setPosition(0, -0.32, 0.04);
    shoe.transform.setRotationEuler(Math.PI / 2, 0, 0);
    mesh(shoe, GEO.shoe, shoeMat, false);
    return hip;
  };

  return {
    root,
    body,
    head,
    face,
    armL: arm(-1),
    armR: arm(1),
    legL: leg(-1),
    legR: leg(1),
    phase: 0,
    blend: 0,
    time: 0,
  };
}

const BODY_Y = 0.66;

/**
 * Procedural walk / idle pose. `speed` in m/s, `stride` scales cadence (radians of phase per metre).
 * Negative X rotation swings a hanging limb toward +Z (forward).
 */
export function animateChibi(c, dt, speed, stride = 4.4) {
  c.time += dt;
  c.phase += speed * stride * dt;
  const target = Math.min(1, speed / 1.6);
  c.blend += (target - c.blend) * Math.min(1, dt * 10);
  const w = c.blend;
  const swing = Math.sin(c.phase) * 0.62 * w;
  const idle = Math.sin(c.time * 1.7) * (1 - w);
  c.legL.transform.setRotationEuler(-swing, 0, 0);
  c.legR.transform.setRotationEuler(swing, 0, 0);
  c.armL.transform.setRotationEuler(swing * 0.85, 0, -0.1 - idle * 0.03);
  c.armR.transform.setRotationEuler(-swing * 0.85, 0, 0.1 + idle * 0.03);
  const bob = Math.abs(Math.cos(c.phase)) * 0.035 * w + idle * 0.008;
  c.body.transform.setPosition(0, BODY_Y + bob, 0);
  c.body.transform.setRotationEuler(0.1 * w, Math.sin(c.phase) * 0.07 * w, 0);
  c.head.transform.setRotationEuler(-0.06 * w + idle * 0.025, Math.sin(c.time * 0.6) * 0.12 * (1 - w), 0);
}

/** Seated cycling pose: hands forward on the bars, legs pedalling with `crank` (radians). */
export function poseCycling(c, dt, crank, effort) {
  c.time += dt;
  c.blend = 0;
  const a = Math.sin(crank);
  const b = Math.sin(crank + Math.PI);
  c.legL.transform.setRotationEuler(-0.75 + a * 0.42, 0, -0.08);
  c.legR.transform.setRotationEuler(-0.75 + b * 0.42, 0, 0.08);
  c.armL.transform.setRotationEuler(-1.05, 0, 0.12);
  c.armR.transform.setRotationEuler(-1.05, 0, -0.12);
  c.body.transform.setPosition(0, BODY_Y, 0);
  c.body.transform.setRotationEuler(0.32 + effort * 0.08, 0, 0);
  c.head.transform.setRotationEuler(-0.3, 0, 0);
}
