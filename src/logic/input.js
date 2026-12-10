// Pure input mapping. No DOM, no engine: unit-tested with `node --test`.

const KEY_AXES = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

export const ACTION_KEYS = {
  KeyE: 'mount',
  KeyF: 'mount',
  KeyP: 'photo',
  KeyG: 'flourish',
  // Q also puts down the weapon in hand; with one in hand the key does that and does not turn the view.
  KeyQ: 'camLeft',
  KeyR: 'camRight',
  // On foot. In the helicopter the same key is held to climb (FLIGHT_KEYS), and the press is ignored.
  Space: 'jump',
  KeyT: 'weather',
  KeyN: 'time',
  // The mouse does this too: a left click while the pointer is captured (see src/input.js).
  KeyJ: 'attack',
  // What is in hand: the fists, or one of the two weapons carried (see src/logic/weapons.js).
  Digit1: 'slot1',
  Digit2: 'slot2',
  Digit3: 'slot3',
};

/** Held on foot to sprint (and on the bicycle to pedal harder). In the helicopter the same keys descend. */
export const SPRINT_KEYS = ['ShiftLeft', 'ShiftRight'];
/** A touch stick pushed past this fraction of its travel sprints; full walking speed is reached at it. */
export const SPRINT_RING = 0.9;

/**
 * On-foot (and bicycle) input from the two stick sources: { stick, sprint }.
 * Keyboard: Shift sprints while a direction is held. Touch: the outer ring of the stick sprints, and
 * the travel inside it is stretched so the ring's edge is still full walking speed.
 */
export function footInput(keyStick, touchStick, held) {
  const k = Math.hypot(keyStick.x, keyStick.y);
  const t = Math.hypot(touchStick.x, touchStick.y);
  if (t > k) {
    const gain = Math.min(1, t / SPRINT_RING) / t;
    return { stick: { x: touchStick.x * gain, y: touchStick.y * gain }, sprint: t > SPRINT_RING };
  }
  return { stick: keyStick, sprint: k > 0 && SPRINT_KEYS.some((code) => held.has(code)) };
}

/** Keys that only do something in the helicopter. */
const FLIGHT_KEYS = {
  climb: ['Space'],
  descend: ['ShiftLeft', 'ShiftRight'],
  bankLeft: ['KeyZ'],
  bankRight: ['KeyC'],
};

/** Keyboard codes held -> helicopter extras { climb: -1..1 (up positive), bank: -1..1 (right positive) }. */
export function keysToFlight(held) {
  const on = (name) => (FLIGHT_KEYS[name].some((code) => held.has(code)) ? 1 : 0);
  return { climb: on('climb') - on('descend'), bank: on('bankRight') - on('bankLeft') };
}

/** Keyboard codes held -> the car's handbrake (0 or 1). Space: in a car it never means anything else. */
export function keysToHandbrake(held) {
  return held.has('Space') ? 1 : 0;
}

/**
 * Stick + extras -> pilot input for src/logic/flight.js. The stick pitches the nose (forward = nose down)
 * and turns the heading; `lift` is the 升 / 降 touch buttons (-1, 0, 1) and wins over the keys when held.
 */
export function flightInput(stick, keys, lift = 0) {
  return { climb: lift || keys.climb, forward: stick.y, turn: stick.x, bank: keys.bank };
}

/** Keyboard codes held -> stick vector {x: right, y: forward}, length <= 1. */
export function keysToStick(held) {
  let x = 0;
  let y = 0;
  for (const code of held) {
    const axis = KEY_AXES[code];
    if (axis) {
      x += axis[0];
      y += axis[1];
    }
  }
  x = Math.max(-1, Math.min(1, x));
  y = Math.max(-1, Math.min(1, y));
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  return { x, y };
}

/** Radial dead zone + clamp for an analog stick. */
export function shapeStick(x, y, deadZone = 0.14) {
  const len = Math.hypot(x, y);
  if (len <= deadZone) return { x: 0, y: 0 };
  const out = Math.min(1, (len - deadZone) / (1 - deadZone));
  return { x: (x / len) * out, y: (y / len) * out };
}

/** Whichever source is pushed harder wins (keyboard and touch never fight). */
export function mergeSticks(a, b) {
  return Math.hypot(a.x, a.y) >= Math.hypot(b.x, b.y) ? a : b;
}

/**
 * Stick (x right, y forward on screen) -> world XZ direction, relative to the camera.
 * `camYaw` is the yaw the camera looks along: forward = (sin yaw, cos yaw).
 * Screen-right is the camera's right-hand side, which in this (right-handed, +Y up)
 * world is (-cos yaw, sin yaw).
 */
export function stickToWorld(stick, camYaw) {
  const fx = Math.sin(camYaw);
  const fz = Math.cos(camYaw);
  const rx = -fz;
  const rz = fx;
  return { x: fx * stick.y + rx * stick.x, z: fz * stick.y + rz * stick.x };
}

/** Shortest signed angular difference b - a, in (-PI, PI]. */
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d <= -Math.PI) d += Math.PI * 2;
  return d;
}

/** Turn `yaw` toward `target` by at most `maxStep` radians. */
export function turnToward(yaw, target, maxStep) {
  const d = angleDelta(yaw, target);
  if (Math.abs(d) <= maxStep) return target;
  return yaw + Math.sign(d) * maxStep;
}
