// The light balance of the scene, and what it does to a shadow. Pure numbers.
//
// The renderer shades a directional light as albedo / pi * intensity * cos(angle), the sky (a spherical-
// harmonics probe) as albedo * irradiance * intensity, and darkens only the first directional light where
// it is shadowed. So whether a shadow can be seen is decided here, by how much of the light on the ground
// is the sun's, long before any shadow-map setting matters.

/** Direction to the sun (not normalised). */
export const SUN_DIRECTION = [0.46, 0.66, 0.59];
/** Direction to the soft fill light on the far side. */
export const FILL_DIRECTION = [-0.5, 0.55, -0.6];

/**
 * Sun, fill, sky and exposure, tuned together by measurement: the ground in a tree's shadow is a good
 * quarter darker on screen than the lit ground beside it. `environment` only feeds reflections (it is
 * raised to make up for the lower exposure, so metal and glass keep their brightness); `fill` lifts the
 * faces the sun does not reach.
 */
export const LIGHT = { sun: 9, fill: 1.2, sky: 0.4, environment: 1.3, exposure: 0.6, shadowDarkness: 0.88 };

/** Irradiance the engine's procedural studio probe gives an upward-facing surface at intensity 1 (measured). */
export const SKY_IRRADIANCE_UP = 2.14;

const up = (d) => d[1] / Math.hypot(d[0], d[1], d[2]);

/**
 * Light on flat ground, in units of its albedo, before exposure and tone mapping:
 * { sun, fill, sky, lit, shadowed, ratio } where ratio = shadowed / lit (1 = the shadow cannot be seen).
 */
export function groundLight(light = LIGHT, sunDirection = SUN_DIRECTION, fillDirection = FILL_DIRECTION) {
  const sun = (light.sun * Math.max(0, up(sunDirection))) / Math.PI;
  const fill = (light.fill * Math.max(0, up(fillDirection))) / Math.PI;
  const sky = light.sky * SKY_IRRADIANCE_UP;
  const lit = sun + fill + sky;
  const shadowed = sun * (1 - light.shadowDarkness) + fill + sky;
  return { sun, fill, sky, lit, shadowed, ratio: shadowed / lit };
}
