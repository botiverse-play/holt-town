// Third-person follow camera maths. Pure.
import { angleDelta } from './input.js';

/** Follow distance on foot (m). */
export const BASE_DISTANCE = 6.4;

/** How the camera frames each thing the player can be in: distance (m) and extra downward tilt (rad). */
export const CAMERA_RIGS = {
  foot: { distance: BASE_DISTANCE, raise: 0 },
  sprint: { distance: BASE_DISTANCE + 1.1, raise: 0 },
  bike: { distance: BASE_DISTANCE, raise: 0 },
  car: { distance: 10.5, raise: 0.06 },
  heli: { distance: 19, raise: 0.2 },
};

export function createFollowCamera(yaw) {
  return { yaw, pitch: 0.34, distance: BASE_DISTANCE, raise: 0, idle: 10, tx: 0, ty: 0, tz: 0, ready: false };
}

/** Drag to orbit: dx/dy in CSS pixels. Dragging right swings the view to the right. */
export function orbitCamera(cam, dx, dy) {
  cam.yaw -= dx * 0.0052;
  cam.pitch = Math.max(0.08, Math.min(1.15, cam.pitch + dy * 0.004));
  cam.idle = 0;
}

/**
 * Follow `target` {x, y, z, yaw, speed}. When the player moves and has not dragged recently,
 * the camera drifts back behind the heading (`followRate` rad/s per rad of error).
 * `rig` is one of CAMERA_RIGS.
 */
export function updateFollowCamera(cam, dt, target, followRate, minHeightAt, rig = CAMERA_RIGS.foot) {
  cam.idle += dt;
  // Ease to the rig: pulling back (and up) for a vehicle takes about a second.
  const ease = Math.min(1, dt * 2.6);
  cam.distance += (rig.distance - cam.distance) * ease;
  cam.raise += (rig.raise - cam.raise) * ease;
  if (cam.idle > 1.6 && target.speed > 0.6 && followRate > 0) {
    const err = angleDelta(cam.yaw, target.yaw);
    // Walking toward the camera should not spin the view.
    if (Math.abs(err) < 2.5) cam.yaw += err * Math.min(1, followRate * dt);
  }
  const k = cam.ready ? Math.min(1, dt * 9) : 1;
  cam.tx += (target.x - cam.tx) * k;
  cam.ty += (target.y + 1.15 - cam.ty) * k;
  cam.tz += (target.z - cam.tz) * k;
  cam.ready = true;
  const pitch = Math.min(1.3, cam.pitch + cam.raise);
  const flat = Math.cos(pitch) * cam.distance;
  const px = cam.tx - Math.sin(cam.yaw) * flat;
  const pz = cam.tz - Math.cos(cam.yaw) * flat;
  let py = cam.ty + Math.sin(pitch) * cam.distance;
  if (minHeightAt) py = Math.max(py, minHeightAt(px, pz) + 0.6);
  return { position: [px, py, pz], target: [cam.tx, cam.ty, cam.tz] };
}
