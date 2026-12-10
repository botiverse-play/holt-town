// The scene as the engine will draw it, set up by src/world.js on the engine's outdoor preset.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestScene } from './helpers/engine.mjs';
import { FILL_DIRECTION, LIGHT } from '../src/logic/light.js';
import { WEATHER_PARAMS } from '../src/logic/weather.js';

const { setupEnvironment } = await import('../src/world.js');
const { scene } = await createTestScene();
const env = setupEnvironment(scene);

test('scene: the outdoor preset gives the haze, far plane and shadows the town was tuned with', () => {
  const { scene3d } = scene.toScene3D();
  // The clear day of the weather table is the preset's haze; src/sky.js takes over from the first frame.
  assert.deepEqual({ ...scene.fog }, { enabled: true, mode: 'linear', near: WEATHER_PARAMS.clear.fogNear, far: WEATHER_PARAMS.clear.fogFar, color: 0xcfe4f2 });
  assert.equal(env.camera.far, 700);
  assert.equal(scene3d.floor.enabled, false);
  const s = scene3d.shadows;
  assert.deepEqual(
    [s.enabled, s.cascades, s.frustumSize, s.near, s.far, s.bias, s.snapToTexels, s.mapSize],
    [true, 2, 20, 0.5, 140, 0.0018, true, 2048],
  );
  // The two the town keeps for itself: the far cascade's reach (20 m x 4.2 = 84 m) and the darkness.
  assert.equal(s.cascadeSplitRatio, 4.2);
  assert.equal(s.darkness, LIGHT.shadowDarkness);
  assert.equal(scene.shadowFollow, null, 'the shadow box is centred by the game (src/main.js)');
});

test('scene: one sun, and the fill beside it is the one the scene adds, with the town\'s values', () => {
  const lights = () => scene.toScene3D().scene3d.lights;
  assert.equal(lights().length, 2);
  const [sun, fill] = lights();
  assert.equal(sun.intensity, LIGHT.sun);
  assert.equal(fill.intensity, LIGHT.fill);
  assert.equal(fill.color, 0xa9c8ee);
  const n = Math.hypot(...FILL_DIRECTION);
  fill.direction.forEach((v, i) => assert.ok(Math.abs(v - FILL_DIRECTION[i] / n) < 1e-12));
  assert.ok(Math.abs(Math.hypot(...fill.direction) - 1) < 1e-12, 'unit length, as a DirectLight would hand it on');
  // src/sky.js dims it through the handle setupEnvironment returns.
  env.fill.intensity = 0.3;
  assert.equal(lights()[1].intensity, 0.3);
  env.fill.intensity = LIGHT.fill;
});
