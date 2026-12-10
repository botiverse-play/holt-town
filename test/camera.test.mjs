import test from 'node:test';
import assert from 'node:assert/strict';
import { createFollowCamera, orbitCamera, updateFollowCamera } from '../src/logic/camera.js';

test('camera sits behind and above the target', () => {
  const cam = createFollowCamera(0);
  const out = updateFollowCamera(cam, 0.016, { x: 0, y: 0, z: 0, yaw: 0, speed: 0 }, 1);
  assert.ok(out.position[2] < -4, 'behind (-Z) a +Z-facing target');
  assert.ok(out.position[1] > 2);
  assert.deepEqual(out.target, [0, 1.15, 0]);
});

test('camera drifts behind a moving target, but not right after a drag', () => {
  const cam = createFollowCamera(0);
  const target = { x: 0, y: 0, z: 0, yaw: 1, speed: 4 };
  updateFollowCamera(cam, 0.1, target, 1.5);
  assert.ok(cam.yaw > 0);
  orbitCamera(cam, 10, 0);
  const yaw = cam.yaw;
  updateFollowCamera(cam, 0.1, target, 1.5);
  assert.equal(cam.yaw, yaw);
});

test('camera never dips under the ground', () => {
  const cam = createFollowCamera(0);
  cam.pitch = 0.08;
  const out = updateFollowCamera(cam, 0.016, { x: 0, y: 0, z: 0, yaw: 0, speed: 0 }, 1, () => 5);
  assert.ok(out.position[1] >= 5.6);
});
