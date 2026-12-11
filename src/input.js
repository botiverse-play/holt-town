// DOM input: keyboard, mouse buttons, on-screen joystick (touch) and drag-to-orbit.
// The joystick maths is the engine's own pure helper; the engine's VirtualJoystick class itself
// needs the 2D game runtime, so the DOM part lives here.
import { computeJoystickVector } from '@holtjs/stage/joystick';
import { ACTION_KEYS, footInput, keysToFlight, keysToHandbrake, keysToStick, mergeSticks } from './logic/input.js';

const STICK_RADIUS = 52;

export function createInput({ host, stickEl, knobEl, liftUpEl, liftDownEl, handbrakeEl, aimEl, onAction, onActionEnd = null, onOrbit }) {
  const held = new Set();
  // Keys whose press was used up by an action: they do not count as held until let go.
  const spent = new Set();
  let touchStick = { x: 0, y: 0 };
  let lift = 0;
  // Hold to aim: the right mouse button while the pointer is captured, or the 瞄 button (touch).
  let aimMouse = false;
  let aimTouch = false;

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    const action = ACTION_KEYS[e.code];
    // An action that answers true has taken the key for itself (Q putting a weapon down, not turning the view).
    if (action && !e.repeat && onAction(action) === true) spent.add(e.code);
    if (!spent.has(e.code)) held.add(e.code);
  });
  window.addEventListener('keyup', (e) => {
    held.delete(e.code);
    spent.delete(e.code);
    // The attack key is also held (it draws the slingshot): say when it is let go.
    if (onActionEnd && ACTION_KEYS[e.code] === 'attack') onActionEnd('attack');
    // Space jumps and climbs: it must never "click" whichever button was used last.
    if (e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('blur', () => {
    held.clear();
    spent.clear();
    lift = 0;
    aimMouse = false;
    aimTouch = false;
    if (onActionEnd) onActionEnd('cancel');
  });

  // --- climb / descend buttons (held) -------------------------------------------------
  const holdButton = (el, value) => {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      lift = value;
      el.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    const release = () => {
      if (lift === value) lift = 0;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  holdButton(liftUpEl, 1);
  holdButton(liftDownEl, -1);
  // The handbrake button (held), shown only while driving.
  let handbrakeHeld = 0;
  if (handbrakeEl) {
    handbrakeEl.addEventListener('pointerdown', (e) => {
      handbrakeHeld = 1;
      handbrakeEl.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    for (const type of ['pointerup', 'pointercancel']) handbrakeEl.addEventListener(type, () => (handbrakeHeld = 0));
    handbrakeEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // The aim button (held), shown only with a ranged weapon in hand. Dragging the thumb that holds it turns
  // the view, so one thumb can aim; so does dragging anywhere else on the view with another finger.
  if (aimEl) {
    let aimPointer = null;
    let ax = 0;
    let ay = 0;
    aimEl.addEventListener('pointerdown', (e) => {
      aimTouch = true;
      aimPointer = e.pointerId;
      ax = e.clientX;
      ay = e.clientY;
      try {
        aimEl.setPointerCapture(e.pointerId);
      } catch {}
      e.preventDefault();
    });
    aimEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== aimPointer) return;
      onOrbit(e.clientX - ax, e.clientY - ay);
      ax = e.clientX;
      ay = e.clientY;
    });
    for (const type of ['pointerup', 'pointercancel']) {
      aimEl.addEventListener(type, (e) => {
        if (e.pointerId !== aimPointer) return;
        aimPointer = null;
        aimTouch = false;
      });
    }
    aimEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // --- joystick -------------------------------------------------------------------------
  let stickPointer = null;
  let originX = 0;
  let originY = 0;
  const setKnob = (dx, dy) => {
    knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  stickEl.addEventListener('pointerdown', (e) => {
    stickPointer = e.pointerId;
    stickEl.setPointerCapture(e.pointerId);
    const rect = stickEl.getBoundingClientRect();
    originX = rect.left + rect.width / 2;
    originY = rect.top + rect.height / 2;
    moveStick(e);
    e.preventDefault();
  });
  function moveStick(e) {
    if (e.pointerId !== stickPointer) return;
    const v = computeJoystickVector(e.clientX - originX, e.clientY - originY, STICK_RADIUS, 0.12);
    touchStick = { x: v.x, y: -v.y }; // screen-down is positive in the helper; forward is up
    setKnob(v.knobDx, v.knobDy);
  }
  function endStick(e) {
    if (e.pointerId !== stickPointer) return;
    stickPointer = null;
    touchStick = { x: 0, y: 0 };
    setKnob(0, 0);
  }
  stickEl.addEventListener('pointermove', moveStick);
  stickEl.addEventListener('pointerup', endStick);
  stickEl.addEventListener('pointercancel', endStick);

  // --- drag to orbit --------------------------------------------------------------------
  let orbitPointer = null;
  let lastX = 0;
  let lastY = 0;
  host.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#stick, #buttons, #lift, #drive, #hud, #arms')) return;
    // Mouse: a click on the view captures the pointer, after which moving the mouse turns the view
    // (Esc lets go). Touch and pen keep drag-to-orbit; so does the mouse if capture is refused.
    // While the pointer is captured a click is not a drag (and capturing it again is an error): the
    // buttons are read below, from the mouse events.
    if (document.pointerLockElement === host) return;
    if (e.pointerType === 'mouse' && host.requestPointerLock) {
      try {
        const asked = host.requestPointerLock();
        if (asked && asked.catch) asked.catch(() => {});
      } catch {}
    }
    orbitPointer = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    try {
      host.setPointerCapture(e.pointerId);
    } catch {}
  });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === host) onOrbit(e.movementX, e.movementY);
  });
  // The buttons of a captured mouse: left attacks (the click that captured it did not) and, held, draws
  // the slingshot until it is let go; right is held to aim. Mouse events, not pointer events: with the right button already down, pressing the left one is
  // no new `pointerdown`, only a `pointermove` with other `buttons`.
  document.addEventListener('mousedown', (e) => {
    if (document.pointerLockElement !== host) return;
    if (e.button === 0) onAction('attack');
    if (e.button === 2) aimMouse = true;
    e.preventDefault();
  });
  document.addEventListener('mouseup', (e) => {
    if (e.button === 0 && onActionEnd) onActionEnd('attack');
    if (e.button === 2) aimMouse = false;
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== host) aimMouse = false;
  });
  // No browser menu on the game: not on the view, and not from a captured mouse wherever it reports to.
  document.addEventListener('contextmenu', (e) => {
    if (document.pointerLockElement === host) e.preventDefault();
  });
  host.addEventListener('pointermove', (e) => {
    if (e.pointerId !== orbitPointer || document.pointerLockElement === host) return;
    onOrbit(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const endOrbit = (e) => {
    if (e.pointerId === orbitPointer) orbitPointer = null;
  };
  host.addEventListener('pointerup', endOrbit);
  host.addEventListener('pointercancel', endOrbit);
  host.addEventListener('contextmenu', (e) => e.preventDefault());

  // Show the joystick on touch devices (or as soon as a finger lands).
  const showStick = () => stickEl.classList.add('on');
  if (window.matchMedia('(pointer: coarse)').matches) showStick();
  window.addEventListener('touchstart', showStick, { once: true, passive: true });

  return {
    /** Current move stick: x right, y forward, length <= 1. */
    stick() {
      return mergeSticks(keysToStick(held), touchStick);
    },
    /** On foot and on the bicycle: { stick, sprint } (Shift, or the touch stick pushed to its outer ring). */
    foot() {
      return footInput(keysToStick(held), touchStick, held);
    },
    /** Helicopter extras: { climb, bank } from the keys, and the held 升 / 降 button (-1, 0, 1). */
    flight() {
      return { keys: keysToFlight(held), lift };
    },
    /** The car's handbrake, 0 or 1: Space, or the held 手刹 button. */
    handbrake() {
      return handbrakeHeld || keysToHandbrake(held);
    },
    /** True while the aim button is held: the right mouse button (pointer captured) or the 瞄 button. */
    aim() {
      return aimMouse || aimTouch;
    },
    /** Keyboard camera turn: -1 left, +1 right. */
    cameraTurn() {
      return (held.has('KeyR') ? 1 : 0) - (held.has('KeyQ') ? 1 : 0);
    },
  };
}
