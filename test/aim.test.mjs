import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIM, MUZZLE, aimCarry, aimEase, aimFov, aimMove, aimView, aimWanted, castAim, createAim, mixViews, muzzlePoint, orbitAim,
  rayCollider, rayGround, rayPast, sightDirection, stepAim, wayBlocked,
} from '../src/logic/aim.js';
import {
  MAX_LOB, WEAPONS, cancelDraw, carry, chargeOf, createDraw, drawCharge, dropAt, flightOf, flyPellet, launchVelocity, lobElevation,
  passHeight, releaseDraw, shotOf, solidAt, solveLaunch, startDraw, stepDraw,
} from '../src/logic/weapons.js';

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
  // Drawing the sling brings the arm back: bent more, the further it is drawn.
  const half = aimCarry(0, 0.5);
  const drawn = aimCarry(0, 1);
  assert.ok(level.straight > half.straight && half.straight > drawn.straight && drawn.straight > 0.4);
  assert.ok(drawn.dir[2] > 0.9, 'still along the sight');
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

// --- the flight ----------------------------------------------------------------------------------

const R = WEAPONS.sling.ranged;
const DEG = Math.PI / 180;

/** The pellet's path stepped as the engine steps it: [x, y, z] every 1/60 s until `until(p)` or 4 s. */
function path(origin, velocity, until) {
  const p = [...origin];
  const v = [...velocity];
  const out = [[...p]];
  const dt = 1 / 60;
  for (let t = 0; t < 4; t += dt) {
    const f = flightOf(t, R);
    v[1] -= f.gravity * dt;
    const damp = 1 / (1 + f.drag * dt);
    for (let i = 0; i < 3; i++) {
      v[i] *= damp;
      p[i] += v[i] * dt;
    }
    out.push([...p]);
    if (until(p)) break;
  }
  return out;
}

/** The nearest the polyline `pts` comes to point `q` (m). */
function nearest(pts, q) {
  let best = Infinity;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1];
    const d = [0, 1, 2].map((i) => pts[k][i] - a[i]);
    const f = Math.max(0, Math.min(1, [0, 1, 2].reduce((sum, i) => sum + (q[i] - a[i]) * d[i], 0) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2)));
    best = Math.min(best, Math.hypot(...[0, 1, 2].map((i) => a[i] + d[i] * f - q[i])));
  }
  return best;
}

test('the charge: a tap is the least shot, holding draws it full in under a second', () => {
  assert.equal(chargeOf(0), 0);
  assert.equal(chargeOf(R.tap), 0, 'a tap');
  assert.equal(chargeOf(R.full), 1);
  assert.equal(chargeOf(5), 1, 'held on: it stays full');
  assert.ok(R.full >= 0.8 && R.full <= 1 && R.tap < 0.2);
  let last = 0;
  for (let t = R.tap; t <= R.full + 1e-9; t += 0.02) {
    const c = chargeOf(t);
    assert.ok(c >= last && c <= 1, `rising at ${t}`);
    last = c;
  }
  assert.ok(chargeOf((R.tap + R.full) / 2) > 0.6, 'most of it comes early: half the time is well over half the draw');
  // What the charge buys: speed, reach and what it lands with.
  const tap = shotOf(0);
  const half = shotOf(0.5);
  const full = shotOf(1);
  assert.deepEqual([tap.speed, full.speed], R.speed);
  assert.deepEqual([tap.power, full.power], R.power);
  assert.ok(tap.speed < half.speed && half.speed < full.speed);
  assert.ok(tap.power < half.power && half.power < full.power && full.power >= 2 * tap.power);
  assert.ok(tap.reach >= 15 && full.reach >= 30 && full.reach > 1.7 * tap.reach, `effective range ${tap.reach} .. ${full.reach} m`);
  assert.deepEqual(shotOf(7), shotOf(1));
  assert.deepEqual(shotOf(-1), shotOf(0));
});

test('the draw: press starts it, release looses with the charge held, a tap is the least, cancel looses nothing', () => {
  const d = createDraw();
  assert.equal(releaseDraw(d), -1, 'nothing drawn: nothing to loose');
  assert.equal(drawCharge(d), 0);
  // A tap: down and up within a few frames.
  assert.equal(startDraw(d), true);
  assert.equal(startDraw(d), false, 'already drawing');
  for (let i = 0; i < 4; i++) stepDraw(d, 1 / 60);
  assert.equal(releaseDraw(d), 0);
  assert.equal(d.on, false);
  // Held half a second: most of the way; held a second: full.
  startDraw(d);
  for (let i = 0; i < 30; i++) stepDraw(d, 1 / 60);
  const half = drawCharge(d);
  assert.ok(half > 0.5 && half < 1);
  assert.equal(releaseDraw(d), half);
  startDraw(d);
  for (let i = 0; i < 60; i++) stepDraw(d, 1 / 60);
  assert.equal(releaseDraw(d), 1);
  // Each draw starts from nothing.
  startDraw(d);
  assert.equal(drawCharge(d), 0);
  for (let i = 0; i < 40; i++) stepDraw(d, 1 / 60);
  // Cancelled (the aim button let go, the weapon changed): the release that follows looses nothing.
  assert.equal(cancelDraw(d), true);
  assert.equal(d.on, false);
  assert.equal(releaseDraw(d), -1);
  assert.equal(cancelDraw(d), false);
  // Time does not pass for a sling that is not drawn.
  stepDraw(d, 1);
  assert.equal(d.t, 0);
});

test('flat and fast: the drop within the effective range is small, beyond it the pellet comes down', () => {
  const tap = shotOf(0);
  const full = shotOf(1);
  // Fully drawn: under 0.3 m at 30 m, a hand's width at 20 m.
  assert.ok(dropAt(10, full.speed, R) < 0.04);
  assert.ok(dropAt(20, full.speed, R) < 0.12);
  assert.ok(dropAt(30, full.speed, R) < 0.3, `${dropAt(30, full.speed, R)} m at 30 m`);
  // A tap: as flat over its own, shorter, range.
  assert.ok(dropAt(10, tap.speed, R) < 0.1);
  assert.ok(dropAt(tap.reach - 0.5, tap.speed, R) < 0.3);
  // Whatever the draw, the flat flight ends with a quarter of a metre lost.
  for (const c of [0, 0.3, 0.7, 1]) {
    const s = shotOf(c);
    const d = dropAt(s.reach - 0.5, s.speed, R);
    assert.ok(d > 0.15 && d < 0.3, `charge ${c}: ${d} m at ${s.reach} m`);
  }
  // Beyond it: it visibly drops, and soon is down.
  assert.ok(dropAt(tap.reach + 12, tap.speed, R) > 1.5);
  assert.ok(dropAt(full.reach + 17, full.speed, R) > 1.2);
  assert.ok(dropAt(full.reach + 27, full.speed, R) > 3);
  const level = carry(full.speed, 0, R, -1.4);
  assert.ok(level > full.reach && level < 60, `shot level from the hand it is down ${level} m off`);
  assert.ok(carry(tap.speed, 0, R, -1.4) < level - 15, 'a tap comes down much sooner');
  // The pull and the drag by age.
  assert.deepEqual(flightOf(0, R), { gravity: R.flatGravity, drag: R.drag });
  assert.deepEqual(flightOf(R.flat, R), { gravity: R.gravity, drag: R.lateDrag });
  assert.ok(R.gravity > 5 * R.flatGravity);
  // A finer step changes the drop by millimetres: the flight does not hang on the frame rate.
  assert.ok(Math.abs(dropAt(30, full.speed, R, 1 / 240) - dropAt(30, full.speed, R)) < 0.02);
});

test('where the crosshair points: the pellet passes within a few centimetres of the point at 10, 20 and 30 m', () => {
  const origin = muzzlePoint(4, 0.5, -3, 0.6);
  for (const charge of [0, 0.5, 1]) {
    const { speed, reach } = shotOf(charge);
    for (const range of [10, 20, 30]) {
      for (const [side, height] of [[0, 1.2], [0.4, 0.1], [-0.3, 4.5]]) {
        const yaw = 0.6 + side / range;
        const point = [4 + Math.sin(yaw) * range, 0.5 + height, -3 + Math.cos(yaw) * range];
        const sol = solveLaunch(origin, point, speed, R);
        assert.ok(sol.inReach, `charge ${charge}: ${range} m is in reach`);
        near(Math.hypot(...sol.velocity), speed, 1e-9);
        const pts = path(origin, sol.velocity, (p) => Math.hypot(p[0] - origin[0], p[2] - origin[2]) > range + 2);
        const miss = nearest(pts, point);
        assert.ok(miss < 0.03, `charge ${charge}, ${range} m, ${height} m up: passes ${miss} m from the point`);
        // Within the effective range the whole flight keeps to the straight line from the hand to the point.
        if (range > reach) continue;
        const d = [0, 1, 2].map((i) => point[i] - origin[i]);
        const len = Math.hypot(...d);
        let sag = 0;
        for (const p of pts) {
          const f = ((p[0] - origin[0]) * d[0] + (p[1] - origin[1]) * d[1] + (p[2] - origin[2]) * d[2]) / (len * len);
          if (f < 0 || f > 1) continue;
          sag = Math.max(sag, Math.hypot(...[0, 1, 2].map((i) => origin[i] + d[i] * f - p[i])));
        }
        assert.ok(sag < 0.08, `charge ${charge}, ${range} m: the flight bows ${sag} m off the line`);
        assert.ok(sol.time < 0.62, `and takes ${sol.time} s`);
      }
    }
  }
  // Straight up or down: nothing to correct along.
  const up = solveLaunch([0, 1, 0], [0, 9, 0.1], 40, R);
  assert.ok(up.inReach && up.velocity[1] > 39.9);
});

test('a moving target is led by its own velocity over the time of the flight', () => {
  const { speed } = shotOf(0);
  const origin = [0, 1.2, 0];
  const still = solveLaunch(origin, [0, 1, 15], speed, R);
  const led = solveLaunch(origin, [0, 1, 15], speed, R, undefined, [1.5, 0, 0]);
  assert.ok(led.inReach && led.velocity[0] > 0 && Math.abs(still.velocity[0]) < 1e-9);
  // Where the pellet is when it has gone 15 m is where the walker is by then.
  const pts = path(origin, led.velocity, (p) => p[2] >= 15);
  near(pts[pts.length - 1][0], 1.5 * led.time, 0.06);
});

test('out of reach: the lob that carries farthest, but never flatter than the crosshair looks', () => {
  for (const charge of [0, 1]) {
    const { speed } = shotOf(charge);
    // Too far for any launch: not in reach.
    assert.equal(solveLaunch([0, 1.4, 0], [0, 0, 140], speed, R).inReach, false);
    // The lob is the best of its neighbours, and carries well past the flat range.
    const lob = lobElevation(0, speed, R, -1.4);
    assert.ok(lob > 8 * DEG && lob <= MAX_LOB);
    const far = carry(speed, lob, R, -1.4);
    for (const off of [-4 * DEG, 4 * DEG]) assert.ok(far >= carry(speed, lob + off, R, -1.4));
    assert.ok(far > carry(speed, 0, R, -1.4) + 10);
    // The crosshair looking steeper wins: a shot at the sky leaves along the crosshair.
    assert.equal(lobElevation(1.1, speed, R, 0), 1.1);
    assert.equal(lobElevation(1.1, speed, R, 30), 1.1);
    const v = launchVelocity(0.3, lob, speed, [0, 0, 0]);
    near(Math.hypot(...v), speed, 1e-9);
  }
  // Up at something no lob reaches: capped.
  assert.equal(lobElevation(0.2, 36, R, 400), MAX_LOB);
});

test('the flight is stepped as the engine steps it; passHeight says how far over or under a point it passes', () => {
  const { speed } = shotOf(1);
  const origin = [1, 1.2, -2];
  const yaw = 0.4;
  for (const range of [6, 12, 24]) {
    const target = [origin[0] + Math.sin(yaw) * range, origin[1], origin[2] + Math.cos(yaw) * range];
    const v = launchVelocity(yaw, 0, speed, [0, 0, 0]);
    // A level shot passes under a level point by exactly its drop there.
    near(passHeight(origin, v, target, R), -dropAt(range, speed, R), 1e-9);
    // And where the stepped path crosses that distance is the same height.
    const pts = path(origin, v, (p) => Math.hypot(p[0] - origin[0], p[2] - origin[2]) >= range);
    const [a, b] = pts.slice(-2);
    const da = Math.hypot(a[0] - origin[0], a[2] - origin[2]);
    const db = Math.hypot(b[0] - origin[0], b[2] - origin[2]);
    near(a[1] + (b[1] - a[1]) * ((range - da) / (db - da)) - target[1], passHeight(origin, v, target, R), 1e-6);
  }
  assert.ok(Number.isNaN(passHeight(origin, launchVelocity(yaw, 0.02, speed, [0, 0, 0]), [1 + Math.sin(yaw) * 150, 1.2, -2 + Math.cos(yaw) * 150], R)));
  assert.equal(passHeight(origin, [0, speed, 0], [1, 8, -2], R), 0, 'straight overhead: nothing to correct along');
  // flyPellet stops at the floor on the way down, not on the way up.
  const f = flyPellet(20, 8, R, { floor: 0 });
  assert.equal(f.reached, 'floor');
  assert.ok(f.along > 5 && f.time > 0.5);
});

test('the pellet leaves from beside the shoulder on the camera side, close to the crosshair ray', () => {
  for (const yaw of [0, 1.3, -2.2]) {
    const m = muzzlePoint(3, 1, -4, yaw);
    const rx = m[0] - 3;
    const rz = m[2] + 4;
    near(rx * Math.sin(yaw) + rz * Math.cos(yaw), MUZZLE.ahead, 1e-9);
    near(rx * -Math.cos(yaw) + rz * Math.sin(yaw), MUZZLE.right, 1e-9);
    near(m[1], 1 + MUZZLE.up, 1e-9);
    // The crosshair ray at the hero is AIM.shoulder to the right and AIM.height up: the muzzle is within 0.7 m of it.
    const view = aimView(3, 1, -4, yaw, 0);
    const dir = sightDirection(yaw, 0);
    const t = (m[0] - view.position[0]) * dir[0] + (m[1] - view.position[1]) * dir[1] + (m[2] - view.position[2]) * dir[2];
    const off = Math.hypot(...[0, 1, 2].map((i) => view.position[i] + dir[i] * t - m[i]));
    assert.ok(off < 0.7, `${off} m from the ray`);
  }
  assert.ok(MUZZLE.right > 0.3 && MUZZLE.right <= AIM.shoulder, 'on the camera side of the body, not past the camera');
});

test('the way from the hand to the point aimed at: clear, or blocked by what stands beside the hero', () => {
  const flat = () => 0;
  const muzzle = muzzlePoint(0, 0, 0, 0);
  const dummy = { x: 0.6, y: 0, z: 14, r: 0.4, live: true, hitHeight: 1.5 };
  const scene = { targets: [dummy], solids: [[]], groundAt: flat };
  // The crosshair ray from behind the right shoulder, on the dummy.
  const view = aimView(0, 0, 0, 0, 0);
  const eye = view.position;
  const to = [dummy.x - eye[0], 1.5 - eye[1], dummy.z - eye[2]];
  const dir = to.map((v) => v / Math.hypot(...to));
  const aimed = castAim(eye, dir, { ...scene, from: rayPast(eye, dir, 0, 1.2, 0) });
  assert.equal(aimed.kind, 'target');
  assert.equal(wayBlocked(muzzle, aimed, scene), null, 'open ground: clear');
  // A post 1.2 m ahead, left of the crosshair ray but on the line from the hand: blocked, and it says by what.
  const mid = [0, 1, 2].map((i) => muzzle[i] + (aimed.point[i] - muzzle[i]) * 0.1);
  const post = { kind: 'circle', x: mid[0], z: mid[2], r: 0.08, top: 3 };
  const withPost = { ...scene, solids: [[post]] };
  assert.equal(castAim(eye, dir, { ...withPost, from: rayPast(eye, dir, 0, 1.2, 0) }).kind, 'target', 'the crosshair sees past it');
  const stop = wayBlocked(muzzle, aimed, withPost);
  assert.ok(stop && stop.kind === 'solid' && stop.distance < 2);
  // A low thing the pellet clears is no block.
  assert.equal(wayBlocked(muzzle, aimed, { ...scene, solids: [[{ ...post, top: 1 }]] }), null);
  // Another target in the way is one; the target aimed at, met from the side, is not.
  const other = { x: mid[0], y: 0, z: mid[2], r: 0.3, live: true, hitHeight: 1.5 };
  const both = { ...scene, targets: [dummy, other] };
  assert.equal(wayBlocked(muzzle, aimed, both).index, 1);
  // Aimed at the ground: the ground itself at the far end is not in the way, a rise before it is.
  const down = sightDirection(0, -0.2);
  const ground = castAim(eye, down, { targets: [], solids: [[]], groundAt: flat, from: 3 });
  assert.equal(ground.kind, 'ground');
  assert.equal(wayBlocked(muzzle, ground, { targets: [], solids: [[]], groundAt: flat }), null);
  const bank = (x, z) => (z > 3 && z < 4 ? 3 : 0);
  assert.equal(wayBlocked(muzzle, ground, { targets: [], solids: [[]], groundAt: bank }).kind, 'ground');
  // Nothing on the crosshair (the far point): clear unless something stands on the way there.
  const sky = castAim(eye, sightDirection(0, 0.5), { targets: [], solids: [[]], groundAt: flat, from: 3 });
  assert.equal(sky.kind, 'none');
  assert.equal(wayBlocked(muzzle, sky, { targets: [], solids: [[]], groundAt: flat }), null);
});

test('the ray passes under a solid that says where its underside is, and stops on it at its own height', () => {
  const boom = { kind: 'box', x: 0, z: 10, hx: 3, hz: 0.2, yaw: 0, bottom: 1.3, top: 1.7 };
  assert.ok(Math.abs(rayCollider([0, 1.5, 0], [0, 0, 1], boom) - 9.8) < 1e-9, 'level with it: stopped at its near face');
  assert.equal(rayCollider([0, 0.8, 0], [0, 0, 1], boom), Infinity, 'under it');
  assert.equal(rayCollider([0, 2, 0], [0, 0, 1], boom), Infinity, 'over it');
  // Looking up from below, it is met where the ray rises through its underside.
  const d = [0, Math.SQRT1_2, Math.SQRT1_2];
  const far = { ...boom, z: 1.4, hz: 1 };
  const t = rayCollider([0, 0, 0], d, far);
  assert.ok(Math.abs(t * d[1] - 1.3) < 1e-9, `enters at the underside: ${t * d[1]}`);
  const round = { kind: 'circle', x: 0, z: 10, r: 1, bottom: 1.3, top: 1.7 };
  assert.ok(Math.abs(rayCollider([0, 1.5, 0], [0, 0, 1], round) - 9) < 1e-9);
  assert.equal(rayCollider([0, 0.8, 0], [0, 0, 1], round), Infinity);
});
