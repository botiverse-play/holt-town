// The driving feel: the pure pedal / pull / steering numbers, and the same numbers driven through the
// engine's real single-track model.
import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers/engine.mjs';
import { SIM_SLICE, stepCar } from '../src/logic/drive.js';
import { SURFACE } from '../src/logic/layout.js';
import { POWERTRAIN, SOUND_CAR, dragAt, driveAccel, driveInputs, pedals, reverseAccel, steerLimit } from '../src/logic/powertrain.js';

const { createBicycleDriftState3D, evaluateBicycleDriftStep3D } = await import('@holtjs/stage/entity');

/** Open tarmac: no walls, flat. */
const open = (surface = SURFACE.road) => ({
  collision: { resolve: (x, z) => [x, z, 0] },
  blockers: [],
  groundAt: () => 0,
  surfaceAt: () => surface,
});

/** Run `script` ([seconds, stick, handbrake] rows) at `hz` frames a second; `watch(state, t)` sees every frame. */
function run(script, { hz = 60, state = createBicycleDriftState3D({}), surface, condition, watch } = {}) {
  const dt = 1 / hz;
  const extra = { handbrake: 0, condition, out: { braking: false } };
  const env = open(surface);
  let t = 0;
  for (const [seconds, stick, handbrake = 0] of script) {
    extra.handbrake = handbrake;
    for (let i = 0, n = Math.round(seconds * hz); i < n; i++) {
      stepCar(state, dt, stick, env, evaluateBicycleDriftStep3D, extra);
      t += dt;
      if (watch) watch(state, t, extra.out);
    }
  }
  return state;
}
const GO = { x: 0, y: 1 };
const BACK = { x: 0, y: -1 };
const LIFT = { x: 0, y: 0 };

test('the pull is strongest from rest and fades toward top speed, where it only holds the drag', () => {
  let last = Infinity;
  for (let v = 0; v <= POWERTRAIN.topSpeed; v += 0.5) {
    const net = driveAccel(v) - dragAt(v);
    assert.ok(net <= last + 1e-9, `net pull rises at ${v} m/s`);
    assert.ok(net >= -1e-9, `no pull left at ${v} m/s`);
    last = net;
  }
  assert.equal(driveAccel(0), POWERTRAIN.peakAccel);
  assert.ok(Math.abs(driveAccel(POWERTRAIN.topSpeed) - dragAt(POWERTRAIN.topSpeed)) < 1e-9, 'balanced at top speed');
  assert.ok(driveAccel(0) - dragAt(0) > 4 * (driveAccel(18) - dragAt(18)), 'much stronger at low speed');
  assert.ok(driveAccel(5, POWERTRAIN.topSpeed, 0.5) < driveAccel(5), 'a weak engine pulls less');
  assert.ok(reverseAccel(0) > 0 && reverseAccel(0) < driveAccel(0));
});

test('full throttle climbs to top speed without ever losing speed, and stays there', () => {
  let last = 0;
  const reached = {};
  const car = run([[14, GO]], {
    watch(s, t) {
      assert.ok(s.forwardSpeed >= last - 1e-9, `speed fell at ${t.toFixed(2)} s`);
      last = s.forwardSpeed;
      for (const mark of [0.5, 0.9, 0.99]) if (reached[mark] == null && s.forwardSpeed >= POWERTRAIN.topSpeed * mark) reached[mark] = t;
    },
  });
  assert.ok(Math.abs(car.forwardSpeed - POWERTRAIN.topSpeed) < 0.1, `settles at ${car.forwardSpeed}`);
  assert.ok(reached[0.5] < 1.6, `half speed after ${reached[0.5]} s`);
  // The second half of the speed range takes several times as long as the first.
  assert.ok(reached[0.99] > reached[0.5] * 3.5, `0.5: ${reached[0.5]} s, 0.99: ${reached[0.99]} s`);
  assert.ok(reached[0.9] < 4.5, `90 % after ${reached[0.9]} s`);
});

test('S brakes while the car rolls forward, and reverses only once it has stopped', () => {
  const out = {};
  assert.deepEqual(pedals(-1, 12, out), { throttle: 0, brake: 1, braking: true });
  assert.deepEqual(pedals(-1, POWERTRAIN.stopSpeed + 0.01, out), { throttle: 0, brake: 1, braking: true });
  assert.deepEqual(pedals(-1, 0, out), { throttle: -1, brake: 0, braking: false });
  assert.deepEqual(pedals(-0.4, -3, out), { throttle: -0.4, brake: 0, braking: false });
  // The same the other way round: W in a reversing car brakes first.
  assert.deepEqual(pedals(1, -3, out), { throttle: 0, brake: 1, braking: true });
  assert.deepEqual(pedals(1, 0, out), { throttle: 1, brake: 0, braking: false });

  // Through the sim: speed falls all the way to a stop before it ever goes negative, the brake lights
  // are on exactly while it is slowing, and reverse tops out well below the forward speed.
  const car = run([[4, GO]]);
  const from = car.forwardSpeed;
  let lowest = from;
  let lit = 0;
  let stoppedAt = null;
  run([[6, BACK]], {
    state: car,
    watch(s, t, o) {
      if (s.forwardSpeed > POWERTRAIN.stopSpeed) {
        assert.ok(s.forwardSpeed < lowest + 1e-9, 'slowing all the way down');
        assert.ok(o.braking, 'brake lights on');
        lowest = s.forwardSpeed;
        lit++;
      } else if (stoppedAt == null) stoppedAt = t;
      if (s.forwardSpeed < -0.5) assert.ok(!o.braking, 'no brake lights in reverse');
    },
  });
  assert.ok(lit > 30);
  assert.ok(stoppedAt > from / POWERTRAIN.brakeDecel * 0.6 && stoppedAt < 2.5, `stopped after ${stoppedAt} s from ${from} m/s`);
  assert.ok(car.forwardSpeed < -5 && car.forwardSpeed >= -POWERTRAIN.reverseSpeed - 0.01, `reverse speed ${car.forwardSpeed}`);
});

test('lifting off coasts: slower than braking, faster the faster the car goes, and ends in a hold', () => {
  const coasting = run([[6, GO], [1, LIFT]]);
  const braking = run([[6, GO], [1, BACK]]);
  const start = run([[6, GO]]).forwardSpeed;
  assert.ok(coasting.forwardSpeed < start - 2, `drag takes speed off: ${coasting.forwardSpeed}`);
  assert.ok(coasting.forwardSpeed > braking.forwardSpeed + 5, 'far gentler than the brake');
  assert.ok(start - coasting.forwardSpeed > 2 * (run([[1, GO], [1, LIFT]]).forwardSpeed - run([[1, GO], [2, LIFT]]).forwardSpeed), 'drag grows with speed');
  const rest = run([[6, GO], [16, LIFT]]);
  assert.equal(rest.forwardSpeed, 0);
  assert.ok(pedals(0, 0.2).brake > pedals(0, 5).brake, 'held at rest');
  assert.ok(pedals(0, 5).brake > 0 && !pedals(0, 5).braking, 'rolling resistance is not the brake pedal');
});

test('steering authority falls with speed, and a standing car cannot turn', () => {
  assert.equal(steerLimit(0), POWERTRAIN.maxSteerRad);
  assert.equal(steerLimit(4), POWERTRAIN.maxSteerRad);
  let last = Infinity;
  for (let v = 0; v <= 22; v += 1) {
    assert.ok(steerLimit(v) <= last + 1e-12);
    last = steerLimit(v);
  }
  assert.ok(steerLimit(20) < steerLimit(10) * 0.5 && steerLimit(10) < POWERTRAIN.maxSteerRad * 0.6);
  assert.equal(steerLimit(-12), steerLimit(12));

  // In the sim: the heading change per metre travelled is what the wheel can do; it shrinks with speed.
  const turnPerMetre = (speedUp) => {
    const car = run([[speedUp, GO]]);
    const [x0, z0, yaw0] = [car.x, car.z, car.yawRad];
    run([[0.6, { x: 1, y: 0.3 }]], { state: car });
    return Math.abs(car.yawRad - yaw0) / Math.hypot(car.x - x0, car.z - z0);
  };
  const slow = turnPerMetre(0.6);
  const mid = turnPerMetre(1.6);
  const fast = turnPerMetre(8);
  assert.ok(slow > mid * 1.5 && mid > fast * 1.5, `turn per metre: ${slow}, ${mid}, ${fast}`);

  const parked = run([[2, { x: 1, y: 0 }], [2, { x: -1, y: 0 }, 1]]);
  assert.equal(parked.yawRad, 0);
  assert.equal(parked.x, 0);
  assert.equal(parked.z, 0);
});

test('the handbrake lets go of the rear tyres: the car slides, turns in harder and slows', () => {
  const corner = (handbrake) => {
    let slide = 0;
    let drifting = false;
    const car = run([[3, GO]]);
    const yaw0 = car.yawRad;
    run([[1.2, { x: 1, y: 0 }, handbrake]], {
      state: car,
      watch(s) {
        slide = Math.max(slide, Math.abs(s.lateralSlipSpeed));
        drifting = drifting || s.isDrifting;
      },
    });
    return { slide, drifting, turned: Math.abs(car.yawRad - yaw0), speed: Math.hypot(car.vx, car.vz) };
  };
  const grip = corner(0);
  const loose = corner(1);
  assert.ok(loose.slide > grip.slide * 2.5 && loose.slide > 2, `sideways speed ${grip.slide} -> ${loose.slide}`);
  assert.ok(loose.drifting && !grip.drifting, 'it drifts only on the handbrake');
  assert.ok(loose.turned > grip.turned * 1.3, `turned ${grip.turned} -> ${loose.turned}`);
  assert.ok(loose.speed < grip.speed, 'and it costs speed');
  // In a straight line it is a brake, and it holds a standing car.
  const straight = run([[3, GO], [1, LIFT, 1]]);
  assert.ok(straight.forwardSpeed < run([[3, GO], [1, LIFT]]).forwardSpeed - 2);
  assert.equal(straight.x, 0);
  assert.equal(driveInputs(GO, 1, 5).handbrake01, 1);
});

test('the same drive gives the same result at 30, 60 and 120 frames a second', () => {
  const lap = [
    [2.5, GO],
    [1.5, { x: 0.7, y: 1 }],
    [1, { x: -1, y: 0.2 }, 1],
    [0.8, BACK],
    [1.2, { x: -0.4, y: 1 }],
    [2, LIFT],
  ];
  const at = (hz) => run(lap, { hz });
  const ref = at(60);
  assert.ok(Math.hypot(ref.x, ref.z) > 40, 'a real drive');
  for (const hz of [30, 120]) {
    const s = at(hz);
    assert.ok(Math.hypot(s.x - ref.x, s.z - ref.z) < 0.02, `${hz} Hz ends ${Math.hypot(s.x - ref.x, s.z - ref.z)} m away`);
    assert.ok(Math.abs(s.yawRad - ref.yawRad) < 0.002, `${hz} Hz heading`);
    assert.ok(Math.abs(s.forwardSpeed - ref.forwardSpeed) < 0.02, `${hz} Hz speed`);
  }
  // Frame rates that do not divide into the slice still land close.
  for (const hz of [24, 50, 75, 144]) {
    const s = at(hz);
    assert.ok(Math.hypot(s.x - ref.x, s.z - ref.z) < 1.5, `${hz} Hz ends ${Math.hypot(s.x - ref.x, s.z - ref.z)} m away`);
    assert.ok(Math.abs(s.forwardSpeed - ref.forwardSpeed) < 0.3, `${hz} Hz speed`);
  }
  assert.ok(SIM_SLICE <= 1 / 120);
});

test('a worn car: less pull, a lower top speed, a pull to one side, and a dead engine only rolls', () => {
  const worn = { power: 0.5, top: 0.6, pull: 0.3, dead: false };
  const sound = run([[2, GO]]);
  const tired = run([[2, GO]], { condition: worn });
  assert.ok(tired.forwardSpeed < sound.forwardSpeed * 0.75);
  const flatOut = run([[14, GO]], { condition: { ...worn, pull: 0 } });
  assert.ok(Math.abs(flatOut.forwardSpeed - POWERTRAIN.topSpeed * 0.6) < 0.1, `worn top speed ${flatOut.forwardSpeed}`);
  assert.ok(Math.abs(tired.x) > 0.3 && Math.abs(sound.x) < 1e-9, `pulled ${tired.x} m off line`);
  assert.equal(driveInputs(GO, 0, 0, worn).steer, 0, 'no pull while standing');
  assert.equal(driveInputs(GO, 0, 10, SOUND_CAR).steer, 0);
  const dead = run([[3, GO]], { condition: { ...SOUND_CAR, dead: true } });
  assert.equal(dead.forwardSpeed, 0);
  const rolling = run([[3, GO]]);
  run([[1, GO]], { state: rolling, condition: { ...SOUND_CAR, dead: true } });
  assert.ok(rolling.forwardSpeed > 5 && rolling.forwardSpeed < 17, 'a dead engine coasts');
});

test('grass and gravel are slower than tarmac', () => {
  const road = run([[10, GO]]).forwardSpeed;
  const path = run([[10, GO]], { surface: SURFACE.path }).forwardSpeed;
  const grass = run([[10, GO]], { surface: SURFACE.grass }).forwardSpeed;
  assert.ok(road > path + 3 && path > grass + 3 && grass > 5, `${road} / ${path} / ${grass}`);
});
