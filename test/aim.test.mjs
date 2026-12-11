import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIM, aimCarry, aimEase, aimFov, aimMove, aimView, aimWanted, castAim, createAim, lobElevation, mixViews, orbitAim,
  rayCollider, rayGround, rayPast, sightDirection, stepAim,
} from '../src/logic/aim.js';
import { WEAPONS, carry, launchVelocity, passHeight, solidAt } from '../src/logic/weapons.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);

test('aim mode: only while held, on foot, with a ranged weapon in hand', () => {
  const sling = WEAPONS.sling.ranged;
  assert.equal(aimWanted(true, 'foot', sling), true);
  assert.equal(aimWanted(false, 'foot', sling), false, 'not held');
  assert.equal(aimWanted(true, 'foot', WEAPONS.sword.ranged), false, 'a blade: the button does nothing');
  assert.equal(aimWanted(true, 'foot', null), false, 'the fists');
  for (const mode of ['bike', 'car', 'heli']) assert.equal(aimWanted(true, mode, sling), false, `in or on a ${mode}`);
});

test('aim mode: eases in and out in about a fifth of a second and says when it changes', () => {
  const aim = createAim();
  assert.equal(stepAim(aim, 1 / 60, false), null);
  aim.pitch = 0.7; // left over from the last time
  assert.equal(stepAim(aim, 1 / 60, true), 'enter');
  assert.equal(aim.pitch, 0, 'entering starts level');
  assert.ok(aim.on && aim.blend > 0 && aim.blend < 1);
  let frames = 1;
  while (aim.blend < 1 && frames < 100) {
    assert.equal(stepAim(aim, 1 / 60, true), null);
    frames++;
  }
  near(frames / 60, AIM.ease, 0.02);
  assert.equal(stepAim(aim, 1 / 60, false), 'leave');
  assert.equal(aim.on, false);
  for (let i = 0; i < 20; i++) stepAim(aim, 1 / 60, false);
  assert.equal(aim.blend, 0);
  assert.equal(aimEase(0), 0);
  assert.equal(aimEase(1), 1);
  near(aimEase(0.5), 0.5);
  assert.ok(aimEase(0.1) < 0.1 && aimEase(0.9) > 0.9, 'slow at both ends');
});

test('aim view: the mouse looks freely up and down, within limits, and turns the heading', () => {
  const cam = { yaw: 0, pitch: 0.34, idle: 5 };
  const aim = createAim();
  orbitAim(cam, aim, 100, -100);
  assert.ok(cam.yaw < 0, 'dragging right turns right, as in the walking view');
  assert.ok(aim.pitch > 0.2, 'mouse up looks up');
  assert.equal(cam.pitch, 0.34, 'the walking view keeps its own height');
  assert.equal(cam.idle, 0);
  orbitAim(cam, aim, 0, -100000);
  assert.equal(aim.pitch, AIM.maxPitch);
  orbitAim(cam, aim, 0, 100000);
  assert.equal(aim.pitch, AIM.minPitch);
  assert.ok(AIM.maxPitch > 1 && AIM.minPitch < -0.8, 'well above the roofs and down to the feet');
});

test('aim view: behind the right shoulder, closer than the walking view, the centre along the line of sight', () => {
  for (const [yaw, pitch] of [[0, 0], [1.1, 0.4], [-2.3, -0.6], [3, 1.1]]) {
    const v = aimView(5, 2, -3, yaw, pitch);
    const dir = sightDirection(yaw, pitch);
    const look = [0, 1, 2].map((i) => v.target[i] - v.position[i]);
    const len = Math.hypot(...look);
    for (let i = 0; i < 3; i++) near(look[i] / len, dir[i], 1e-9);
    // Relative to the body: behind along the heading, and to the right of it.
    const rx = v.position[0] - 5;
    const rz = v.position[2] + 3;
    const behind = -(rx * Math.sin(yaw) + rz * Math.cos(yaw));
    const right = rx * -Math.cos(yaw) + rz * Math.sin(yaw);
    near(right, AIM.shoulder, 1e-9);
    assert.ok(behind > 0 && behind <= AIM.distance + 1e-9, `behind by ${behind}`);
  }
  assert.ok(AIM.distance < 6.4 / 2, 'much closer than the walking view');
  // Looking up, the camera would sink into the ground: it is held above it, and the centre still looks along the sight.
  const v = aimView(0, 0, 0, 0, 1.1, () => 0);
  assert.ok(v.position[1] >= 0.3);
  const look = [0, 1, 2].map((i) => v.target[i] - v.position[i]);
  near(look[1] / Math.hypot(...look), Math.sin(1.1), 1e-9);
});

test('aim view: blends from the walking view, with a narrower field of view', () => {
  const a = { position: [0, 4, -6], target: [0, 1, 0] };
  const b = { position: [1, 2, -2], target: [1, 2, 6] };
  assert.deepEqual(mixViews(a, b, 0), a);
  assert.deepEqual(mixViews(a, b, 1), b);
  assert.deepEqual(mixViews(a, b, 0.5), { position: [0.5, 3, -4], target: [0.5, 1.5, 3] });
  assert.equal(aimFov(52, 0), 52);
  assert.equal(aimFov(52, 1), AIM.fov);
  assert.ok(AIM.fov < 52);
});

test('aiming: walking is slower, and the arm holds the weapon up along the sight', () => {
  const m = aimMove({ x: 0.6, z: -0.8 });
  near(Math.hypot(m.x, m.z), AIM.speed);
  assert.ok(AIM.speed < 0.7);
  const level = aimCarry(0);
  assert.ok(level.dir[2] > 0.9 && level.dir[1] > -0.1, 'out in front, not hanging');
  assert.ok(aimCarry(0.8).dir[1] > level.dir[1] && aimCarry(-0.6).dir[1] < level.dir[1], 'it follows the sight up and down');
});

test('the ray is followed from past the hero, not from the camera behind them', () => {
  const origin = [0, 2, -3];
  const dir = [0, 0, 1];
  near(rayPast(origin, dir, 0.3, 1.2, 0), 3.5);
  assert.equal(rayPast(origin, dir, 0, 1, -10), 0, 'never negative');
});

test('ray against a collider: boxes (turned or not), circles, and their tops', () => {
  const box = { kind: 'box', x: 0, z: 10, hx: 2, hz: 1, yaw: 0, top: 3 };
  near(rayCollider([0, 1, 0], [0, 0, 1], box), 9);
  assert.equal(rayCollider([5, 1, 0], [0, 0, 1], box), Infinity, 'beside it');
  assert.equal(rayCollider([0, 4, 0], [0, 0, 1], box), Infinity, 'over it');
  assert.equal(rayCollider([0, 1, 0], [0, 0, -1], box), Infinity, 'behind the ray');
  // Down onto its top face.
  const d = sightDirection(0, -Math.PI / 4);
  near(rayCollider([0, 5, 8], d, box), 2 * Math.SQRT2, 1e-9);
  // Starting past its near face (`from`), inside it: it is met at once.
  near(rayCollider([0, 1, 0], [0, 0, 1], box, 9.5), 9.5);
  assert.equal(rayCollider([0, 1, 0], [0, 0, 1], box, 12), Infinity, 'already through it');
  // No top at all: a wall of any height.
  near(rayCollider([0, 400, 0], [0, 0, 1], { kind: 'box', x: 0, z: 10, hx: 2, hz: 1 }), 9);
  // A deck is the height that counts.
  assert.equal(rayCollider([0, 2, 0], [0, 0, 1], { ...box, deck: 1.5 }), Infinity);
  const circle = { kind: 'circle', x: 3, z: 0, r: 1, top: 2 };
  near(rayCollider([0, 1, 0], [1, 0, 0], circle), 2);
  assert.equal(rayCollider([0, 1, 1.01], [1, 0, 0], circle), Infinity);
  assert.equal(rayCollider([3, 5, 0], [0, 1, 0], circle), Infinity, 'straight up from above it');
  near(rayCollider([3, 5, 0], [0, -1, 0], circle), 3);
  // A turned box: the entry point lies on its surface, by the same test a pellet is stopped with.
  const turned = { kind: 'box', x: 4, z: 6, hx: 3, hz: 0.5, yaw: 0.7, top: 5 };
  const dir = sightDirection(0.55, 0.1);
  const t = rayCollider([0, 1, 0], dir, turned);
  assert.ok(Number.isFinite(t));
  const at = (s) => [dir[0] * s, 1 + dir[1] * s, dir[2] * s];
  assert.equal(solidAt([turned], ...at(t - 0.01)), null);
  assert.equal(solidAt([turned], ...at(t + 0.01)), turned);
});

test('ray against the ground: flat, and a rise', () => {
  const d = sightDirection(0, -Math.atan2(2, 10));
  near(rayGround([0, 2, 0], d, () => 0, 0, 60), Math.hypot(2, 10), 0.01);
  assert.equal(rayGround([0, 2, 0], [0, 0, 1], () => 0, 0, 60), Infinity, 'level: never');
  assert.equal(rayGround([0, 2, 0], d, () => 0, 0, 5), Infinity, 'not within reach');
  const hill = (x, z) => Math.max(0, z - 10) * 0.5;
  const t = rayGround([0, 2, 0], [0, 0, 1], hill, 0, 60);
  near(t, 14, 0.01);
});

test('the crosshair picks the first thing on its ray: target, wall or ground', () => {
  const origin = [0, 1.5, 0];
  const dir = [0, 0, 1];
  const dummy = { x: 0, y: 0, z: 12, r: 0.4, live: true, hitHeight: 1.5 };
  const wall = { kind: 'box', x: 0, z: 8, hx: 3, hz: 0.2, yaw: 0, top: 3 };
  const lowWall = { ...wall, top: 1 };
  const flat = () => 0;
  let hit = castAim(origin, dir, { targets: [dummy], solids: [[lowWall]], groundAt: flat });
  assert.equal(hit.kind, 'target');
  assert.equal(hit.index, 0);
  near(hit.distance, 12 - 0.48);
  near(hit.point[2], 11.52);
  hit = castAim(origin, dir, { targets: [dummy], solids: [[wall], null], groundAt: flat });
  assert.equal(hit.kind, 'solid', 'a wall in front of it hides it');
  assert.equal(hit.index, -1);
  near(hit.distance, 7.8);
  hit = castAim(origin, dir, { targets: [{ ...dummy, live: false }], solids: [[lowWall]], groundAt: flat });
  assert.equal(hit.kind, 'none', 'a broken target is not there');
  near(hit.distance, AIM.far);
  assert.deepEqual(hit.point, [0, 1.5, AIM.far]);
  // Looking down in front of the target: the ground.
  hit = castAim(origin, sightDirection(0, -0.3), { targets: [dummy], solids: [[lowWall]], groundAt: flat });
  assert.equal(hit.kind, 'ground');
  near(hit.point[1], 0, 0.01);
  // Something between the camera and the hero is skipped.
  hit = castAim(origin, dir, { targets: [dummy], solids: [[{ ...wall, z: 1 }]], groundAt: flat, from: 2.5 });
  assert.equal(hit.kind, 'target');
  // Beyond the range: nothing.
  hit = castAim(origin, dir, { targets: [{ ...dummy, z: 90 }], groundAt: flat });
  assert.equal(hit.kind, 'none');
});

test('out of reach: the lob that carries farthest, but never flatter than the crosshair looks', () => {
  const { speed, gravity } = WEAPONS.sling.ranged;
  // Level ground: 45 degrees, and no other elevation carries farther.
  const flat = lobElevation(0, speed, gravity, 0);
  near(flat, Math.PI / 4, 1e-9);
  // From a height: flatter than 45, and it is the best of its neighbours.
  const down = lobElevation(-0.2, speed, gravity, -6);
  assert.ok(down < Math.PI / 4 && down > 0.5);
  for (const off of [-0.05, 0.05]) assert.ok(carry(speed, down, gravity, 6) >= carry(speed, down + off, gravity, 6));
  // Up at something too high: capped, unless the crosshair itself looks steeper.
  assert.equal(lobElevation(0.2, speed, gravity, 30), AIM.maxLob);
  assert.equal(lobElevation(1.1, speed, gravity, 30), 1.1);
  assert.equal(lobElevation(1.1, speed, gravity, 0), 1.1, 'a shot at the sky leaves along the crosshair');
  const v = launchVelocity(0.3, lobElevation(0, speed, gravity, 0), speed, [0, 0, 0]);
  near(Math.hypot(...v), speed, 1e-9);
});

test('a pellet stepped as the engine steps it passes under the point the closed form aims at', () => {
  const { speed, gravity } = WEAPONS.sling.ranged;
  const origin = [1, 1.2, -2];
  const yaw = 0.4;
  for (const range of [6, 12, 18]) {
    // The closed form for level ground: the low arc that carries `range`.
    const elevation = 0.5 * Math.asin((gravity * range) / (speed * speed));
    const v = launchVelocity(yaw, elevation, speed, [0, 0, 0]);
    const target = [origin[0] + Math.sin(yaw) * range, origin[1], origin[2] + Math.cos(yaw) * range];
    near(passHeight(origin, v, target, gravity, 0, 1e-4), 0, 0.005);
    const stepped = passHeight(origin, v, target, gravity, 0, 1 / 60);
    const dragged = passHeight(origin, v, target, gravity, 0.02, 1 / 60);
    assert.ok(stepped < -0.01 && dragged < stepped, `short at ${range} m: ${stepped}, ${dragged} with drag`);
    // Raising the point aimed at by the miss brings it back: what src/weapons.js does.
    const up = Math.atan2(-dragged, range);
    const v2 = launchVelocity(yaw, elevation + up, speed, [0, 0, 0]);
    assert.ok(Math.abs(passHeight(origin, v2, target, gravity, 0.02, 1 / 60)) < Math.abs(dragged) / 2);
  }
  assert.ok(Number.isNaN(passHeight(origin, launchVelocity(yaw, 0.1, speed, [0, 0, 0]), [1 + Math.sin(yaw) * 80, 1.2, -2 + Math.cos(yaw) * 80], gravity, 0.02)));
  assert.equal(passHeight(origin, [0, speed, 0], [1, 8, -2], gravity, 0.02), 0, 'straight overhead: nothing to correct along');
});
