import test from 'node:test';
import assert from 'node:assert/strict';
import { GAIT, advanceStride, createStride, hipCeiling, hipDropFor, legInStance, legPhase, strideFor } from '../src/logic/gait.js';

const DT = 1 / 60;

test('stride grows with speed and is clamped at top speed', () => {
  assert.equal(strideFor(0).strideLength, GAIT.strideSlow);
  assert.equal(strideFor(GAIT.topSpeed).strideLength, GAIT.strideFast);
  assert.equal(strideFor(GAIT.topSpeed * 3).strideLength, GAIT.strideFast);
  assert.ok(strideFor(2).strideLength > strideFor(1).strideLength);
  assert.ok(strideFor(2).stepHeight > strideFor(1).stepHeight);
});

test('the two legs are half a cycle apart and never both in swing-free stance at a jog', () => {
  for (let p = 0; p < 1; p += 0.01) {
    assert.ok(Math.abs(Math.abs(legPhase(p, 0) - legPhase(p, 1)) - 0.5) < 1e-9);
    assert.ok(!(legInStance(p, 0) && legInStance(p, 1)), 'duty < 0.5 leaves a flight phase');
  }
});

test('phase follows distance, not time: one stride length is exactly one cycle', () => {
  const s = createStride();
  const speed = GAIT.topSpeed;
  const stride = strideFor(speed).strideLength;
  const frames = 200;
  let unwrapped = 0;
  let last = s.phase;
  for (let i = 0; i < frames; i++) {
    assert.equal(advanceStride(s, DT, speed * DT), true);
    unwrapped += (s.phase - last + 1) % 1;
    last = s.phase;
  }
  assert.ok(Math.abs(unwrapped - (frames * speed * DT) / stride) < 1e-6);
  // Same distance in half the frames (twice the speed is still clamped to the same stride): same phase.
  const t = createStride();
  for (let i = 0; i < frames / 2; i++) advanceStride(t, DT, speed * 2 * DT);
  assert.ok(Math.abs(t.phase - s.phase) < 1e-6);
});

test('standing still with parked feet does nothing', () => {
  const s = createStride();
  assert.equal(advanceStride(s, DT, 0), false);
  assert.equal(s.phase, 0);
  assert.deepEqual(s.held, [true, true]);
  assert.equal(s.moving, false);
});

test('setting off releases the feet and flags the frame', () => {
  const s = createStride();
  advanceStride(s, DT, 3 * DT);
  assert.equal(s.moving, true);
  assert.equal(s.resumed, true);
  assert.deepEqual(s.held, [false, false]);
  advanceStride(s, DT, 3 * DT);
  assert.equal(s.resumed, false);
});

test('after stopping, each foot lands once more and then the stride freezes', () => {
  for (const startFrames of [7, 13, 22, 31]) {
    const s = createStride();
    for (let i = 0; i < startFrames; i++) advanceStride(s, DT, GAIT.topSpeed * DT);
    let frames = 0;
    while (advanceStride(s, DT, 0)) {
      frames++;
      assert.ok(frames < 60, 'settles within a second');
    }
    assert.deepEqual(s.held, [true, true]);
    assert.ok(frames >= 1);
    const frozen = s.phase;
    advanceStride(s, DT, 0);
    assert.equal(s.phase, frozen);
  }
});

test('a foot is only parked at its own touchdown', () => {
  const s = createStride();
  for (let i = 0; i < 9; i++) advanceStride(s, DT, GAIT.topSpeed * DT);
  const before = [legPhase(s.phase, 0), legPhase(s.phase, 1)];
  advanceStride(s, DT, 0);
  for (let i = 0; i < 2; i++) {
    const wrapped = legPhase(s.phase, i) < before[i];
    assert.equal(s.held[i], wrapped);
  }
});

test('turning on the spot shuffles the feet', () => {
  const s = createStride();
  assert.equal(advanceStride(s, DT, 0, 4 * DT), true);
  assert.equal(s.moving, true);
  assert.ok(s.phase > 0);
  // A tiny drift does not.
  const t = createStride();
  assert.equal(advanceStride(t, DT, 0.0005, 0), false);
});

test('hip drop keeps a planted foot in reach for the whole stance', () => {
  const leg = 0.35;
  for (const speed of [0, 1, 2, GAIT.topSpeed]) {
    const { strideLength } = strideFor(speed);
    const drop = hipDropFor(strideLength, leg);
    assert.ok(drop > 0 && drop < leg * 0.35, `drop ${drop} stays a knee bend, not a squat`);
    const farthest = (GAIT.duty * strideLength) / 2;
    assert.ok(Math.hypot(farthest, leg - drop) <= leg + 1e-9, 'ankle at the stance extreme is within leg length');
  }
});

test('hip ceiling is the leg triangle and never collapses to the ground', () => {
  assert.ok(Math.abs(hipCeiling(0, 0.35) - 0.35) < 1e-12);
  assert.ok(Math.abs(hipCeiling(0.21, 0.35) - 0.28) < 1e-9);
  assert.ok(hipCeiling(5, 0.35) > 0.1);
});

test('sprint: about 1.6 times the walk, on longer strides taken faster', async () => {
  const { sprintBlend } = await import('../src/logic/gait.js');
  assert.ok(Math.abs(GAIT.sprintSpeed / GAIT.topSpeed - 1.6) < 1e-9);
  assert.equal(sprintBlend(GAIT.topSpeed), 0);
  assert.equal(sprintBlend(GAIT.sprintSpeed), 1);
  assert.ok(sprintBlend((GAIT.topSpeed + GAIT.sprintSpeed) / 2) > 0.49 && sprintBlend(1) === 0 && sprintBlend(99) === 1);
  const jog = strideFor(GAIT.topSpeed);
  const run = strideFor(GAIT.sprintSpeed, 1);
  assert.equal(run.strideLength, GAIT.strideSprint);
  assert.ok(run.strideLength > jog.strideLength * 1.15, 'longer strides');
  assert.ok(run.stepHeight > jog.stepHeight, 'higher knees');
  const cadence = (speed, s) => speed / s.strideLength;
  assert.ok(cadence(GAIT.sprintSpeed, run) > cadence(GAIT.topSpeed, jog) * 1.2, 'and more of them a second');
  assert.ok(cadence(GAIT.sprintSpeed, run) < 5.5, 'without a blur of legs');
  // Half-way into the sprint the stride is half-way there.
  const mid = strideFor(4.7, 0.5).strideLength;
  assert.ok(mid > jog.strideLength && mid < run.strideLength);
  // Speed alone does not lengthen the stride (a shove is not a sprint).
  assert.equal(strideFor(GAIT.sprintSpeed).strideLength, GAIT.strideFast);
});

test('sprint: the phase still follows distance, one sprint stride to the cycle', () => {
  const s = createStride();
  const frames = 150;
  let unwrapped = 0;
  let last = s.phase;
  for (let i = 0; i < frames; i++) {
    advanceStride(s, DT, GAIT.sprintSpeed * DT, 0, 1);
    unwrapped += (s.phase - last + 1) % 1;
    last = s.phase;
  }
  assert.ok(Math.abs(unwrapped - (frames * GAIT.sprintSpeed * DT) / GAIT.strideSprint) < 1e-6);
});

test('sprint: the knee bend still keeps a planted foot in reach, and stays a bend', () => {
  const leg = 0.35;
  const drop = hipDropFor(GAIT.strideSprint, leg);
  assert.ok(drop > hipDropFor(GAIT.strideFast, leg) && drop < leg * 0.35, `drop ${drop}`);
  assert.ok(Math.hypot((GAIT.duty * GAIT.strideSprint) / 2, leg - drop) <= leg + 1e-9);
});
