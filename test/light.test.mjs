import test from 'node:test';
import assert from 'node:assert/strict';
import { LIGHT, groundLight } from '../src/logic/light.js';

test('the sun carries most of the light on the ground, so its shadow can be seen', () => {
  const g = groundLight();
  assert.ok(g.sun > (g.sky + g.fill) * 1.2, `sun ${g.sun.toFixed(2)} against sky + fill ${(g.sky + g.fill).toFixed(2)}`);
  assert.ok(g.ratio < 0.52, `shadowed ground keeps ${(g.ratio * 100).toFixed(0)} % of the light`);
  assert.ok(g.ratio > 0.3, 'and is not a black hole either');
  // Exposed, the lit ground stays inside the range the tone curve keeps apart (grass albedo is about 0.4).
  assert.ok(g.lit * LIGHT.exposure * 0.4 < 1);
});

test('the balance this replaced: a sun under a sky four times as strong left a shadow of a tenth', () => {
  // (That sky was written 1.05 on the scale of the renderer of the time, which did not divide by pi.)
  const old = groundLight({ sun: 2.5, fill: 0.8, sky: 1.05 * Math.PI, shadowDarkness: 0.62 });
  assert.ok(old.sun < old.sky * 0.3);
  assert.ok(old.ratio > 0.85, `it kept ${(old.ratio * 100).toFixed(0)} % of the light in the shadow`);
  // Darkness alone could not have fixed it.
  assert.ok(groundLight({ sun: 2.5, fill: 0.8, sky: 1.05 * Math.PI, shadowDarkness: 1 }).ratio > 0.8);
});

test('a lower sun lights the ground less and the shadow fades with it', () => {
  const noon = groundLight(LIGHT, [0, 1, 0]);
  const evening = groundLight(LIGHT, [1, 0.15, 0]);
  assert.ok(noon.sun > evening.sun * 5 && noon.ratio < evening.ratio);
  assert.equal(groundLight(LIGHT, [1, -0.2, 0]).sun, 0);
});
