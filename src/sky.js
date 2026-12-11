// Time of day and weather, applied to the engine: the sun and moon, the physical sky and its clouds, the
// haze, precipitation (the engine's camera-wrapped WeatherRenderer3D), the wet road, lamps and lit details
// at night, wind in the trees; and the random events: the lightning flash, the shooting star, the rainbow.
// The numbers come from src/logic/weather.js and src/logic/events.js.
import {
  MeshRenderer, PhysicalMaterial3D, PointLight, WeatherRenderer3D, createBoxGeometry, createSphereGeometry, createTorusGeometry,
  quatFromUnitVectors3D,
} from '@holtjs/stage/entity';
import { skyLook } from './logic/weather.js';
import { flashLook } from './logic/events.js';
import { coverTerrain } from './world.js';

const LAMP_COLOR = 0xffc68a;
/**
 * Point-light intensity of a street lamp fully on, and how far it reaches (m). A point light falls off with
 * the square of the distance (engine 0.89.14 on, both backends): the pool a lamp casts from its post is as
 * bright 4 m and 8 m away as the 26 of the WebGL2 renderer before that, which fell off more slowly.
 */
const LAMP_INTENSITY = 100;
const LAMP_RANGE = 16;
/** The light carried ahead of a driven vehicle: see `beam` in src/main.js for where it rides. */
const HEADLIGHT_INTENSITY = 80;
/** Warm glow given to the kits' accent parts (signs, panes, trim) at night. */
const GLOW_COLOR = 0xffb25a;
const GLOW_INTENSITY = 0.12;
/** Lying snow is shown in this many steps (each one rebuilds the terrain colours). */
const COVER_STEPS = 4;

/** Where the terrain shader's wet band starts, relative to the ground at y = 0 (see `wetRoad`). */
const WET_DRY = -0.6;
const WET_FULL = 0.3;

/** Half the camera's vertical field of view (rad): see setupEnvironment in src/world.js. */
const HALF_FOV = (26 * Math.PI) / 180;
/**
 * The shooting star is a thin glowing bar this far from the eye (m), inside the far plane. The haze takes most
 * of anything at that distance, so it glows far brighter than it should need to: see ENGINE-FRICTION.
 */
const STAR_DISTANCE = 240;
const STAR_GLOW = 60;
/** How much sky the star crosses (rad), and how much of that its tail covers. */
const STAR_TRAVEL = 0.4;
const STAR_TAIL = 0.5;
/** The rainbow: rings this far away (m) around the point opposite the sun, 42 degrees out, red outermost. */
const BOW_DISTANCE = 100;
const BOW_RADIUS = BOW_DISTANCE * Math.tan((42 * Math.PI) / 180);
const BOW_COLORS = [0xff3b30, 0xff9500, 0xffe14d, 0x4cd964, 0x3aa0ff, 0x7a5cff];
const BOW_OPACITY = 0.3;

const lerp = (a, b, t) => a + (b - a) * t;
/** Unit vector at compass angle `az` (0 = +Z, toward +X) and height `el` above the horizon. */
const skyward = (az, el) => [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];

/**
 * `world` is what buildWorld returned; `lights` is { sun, fill } from setupEnvironment.
 * Returns { apply(look inputs), headlight } - call `apply` once a frame before rendering.
 */
export function createSky(scene, world, lights) {
  const baseSky = { ...scene.sky };

  const precipitation = (name, options) => {
    const entity = scene.createRootEntity(name);
    const comp = entity.addComponent(WeatherRenderer3D).configure({ boxSize: [38, 22, 38], ...options });
    entity.isActive = false;
    return { entity, comp, opacity: options.opacity };
  };
  const rain = precipitation('Rain', { mode: 'rain', count: 3000, splashCount: 360, streakLength: 0.9, opacity: 0.6 });
  const snow = precipitation('Snow', { mode: 'snow', count: 2400, splashCount: 0, splashes: false, opacity: 0.9 });

  // Lamps: a point light and a small bright bulb at the head of every lamp-like piece.
  const bulbMaterial = new PhysicalMaterial3D({ color: 0x2a2620, roughness: 0.5, emissive: LAMP_COLOR, emissiveIntensity: 0 });
  const bulbGeometry = createSphereGeometry(0.16, 12, 8);
  const lampRoot = scene.createRootEntity('Lamps');
  const lamps = world.lamps.map((l) => {
    const entity = lampRoot.createChild('Lamp');
    entity.transform.setPosition(l.x, l.y, l.z);
    const light = entity.addComponent(PointLight).configure({ color: LAMP_COLOR, intensity: 0, range: LAMP_RANGE });
    const mr = entity.addComponent(MeshRenderer);
    mr.geometry = bulbGeometry;
    mr.material = bulbMaterial;
    mr.castShadow = false;
    return light;
  });
  lampRoot.isActive = false;

  // One more light rides in front of whatever the player drives.
  const headEntity = scene.createRootEntity('Headlight');
  const headlight = headEntity.addComponent(PointLight).configure({ color: 0xfff1cf, intensity: 0, range: 15 });
  headEntity.isActive = false;

  // Shooting star: one bar, stretched from its tail to its head every frame it is out.
  const starEntity = scene.createRootEntity('ShootingStar');
  const starMesh = starEntity.addComponent(MeshRenderer);
  starMesh.geometry = createBoxGeometry(1, 1, 1);
  starMesh.material = new PhysicalMaterial3D({ color: 0xffffff, roughness: 1, metalness: 0, emissive: 0xe6efff, emissiveIntensity: STAR_GLOW });
  starMesh.castShadow = false;
  starMesh.receiveShadow = false;
  starEntity.isActive = false;
  /** Where in the sky the star that is out began: { az, el }, fixed when it appears. */
  let starPath = null;
  const starQuat = [0, 0, 0, 1];

  // Rainbow: six thin rings round the point opposite the sun; the ground hides what is below the horizon.
  const bowRoot = scene.createRootEntity('Rainbow');
  const bowGeometry = createTorusGeometry(1, 0.012, 8, 128);
  const bowMaterials = BOW_COLORS.map((color, i) => {
    const material = new PhysicalMaterial3D({ color, unlit: true, opacity: 0, alphaMode: 'BLEND', depthWrite: false });
    const ring = bowRoot.createChild('Band');
    const mr = ring.addComponent(MeshRenderer);
    mr.geometry = bowGeometry;
    mr.material = material;
    mr.castShadow = false;
    mr.receiveShadow = false;
    const r = BOW_RADIUS * (1 - i * 0.022);
    ring.transform.setScale(r, r * 0.2, r);
    return material;
  });
  bowRoot.isActive = false;
  const bowQuat = [0, 0, 0, 1];

  const glow = world.accents.map((material) => ({ material, emissive: material.emissive, intensity: material.emissiveIntensity }));
  const hookOf = () => world.terrain.material.shaderHook;
  const dryMin = hookOf() && hookOf().params ? hookOf().params[0] : null;
  let lastWind = -1;
  let lastLamps = -1;
  let coverStep = 0;

  /** Roads shine when wet: see the note at `wetRoad` in ENGINE-FRICTION (the shoreline gloss, moved up to street level). */
  function wetRoad(wet) {
    if (dryMin == null) return;
    // Looked up every time: recolouring the terrain for snow replaces its material.
    hookOf().params[0] = wet > 0.01 ? lerp(WET_DRY, WET_FULL, wet) : dryMin;
  }

  function setCover(cover) {
    const step = Math.round(cover * COVER_STEPS);
    if (step === coverStep) return;
    coverStep = step;
    coverTerrain(world.terrain, step / COVER_STEPS);
  }

  function setLamps(level) {
    const on = level > 0.01;
    if (lampRoot.isActive !== on) lampRoot.isActive = on;
    if (Math.abs(level - lastLamps) < 0.004) return;
    lastLamps = level;
    for (const light of lamps) light.intensity = LAMP_INTENSITY * level;
    bulbMaterial.emissiveIntensity = 5 * level;
    for (const g of glow) {
      g.material.emissive = on ? GLOW_COLOR : g.emissive;
      g.material.emissiveIntensity = on ? GLOW_INTENSITY * level : g.intensity;
    }
  }

  function setWind(wind) {
    if (Math.abs(wind - lastWind) < 0.02) return;
    lastWind = wind;
    for (const tree of world.trees) {
      const hook = tree.canopyMaterial && tree.canopyMaterial.shaderHook;
      if (!hook || !hook.params) continue;
      hook.params[0] = 0.03 + 0.2 * wind; // sway amplitude (m)
      hook.params[1] = 1.1 + 2.4 * wind; // gust speed
    }
  }

  /**
   * `star` is eventEffects().star or null; `view` is { position, target } of the camera. The star is placed
   * where the camera can see sky when it appears, and keeps that place in the sky while it falls.
   */
  function setStar(star, view) {
    if (!star || !view) {
      starPath = null;
      if (starEntity.isActive) starEntity.isActive = false;
      return;
    }
    const [px, py, pz] = view.position;
    if (!starPath) {
      const dx = view.target[0] - px;
      const dz = view.target[2] - pz;
      // The camera looks down at the player: only a band under the top edge of the picture is sky.
      const top = HALF_FOV - Math.atan2(py - view.target[1], Math.hypot(dx, dz));
      const low = Math.max(0.07, 0.45 * top);
      starPath = { az: Math.atan2(dx, dz) + star.side * 0.4, el: lerp(low, Math.max(low + 0.04, 0.92 * top), star.height) };
    }
    const at = (u) => skyward(starPath.az + star.dir * STAR_TRAVEL * (u - 0.5), Math.max(0.03, starPath.el - star.slope * STAR_TRAVEL * (u - 0.3)));
    const head = at(star.t);
    const tail = at(Math.max(0, star.t - STAR_TAIL));
    const d = [head[0] - tail[0], head[1] - tail[1], head[2] - tail[2]];
    const length = Math.hypot(d[0], d[1], d[2]);
    if (length < 1e-4) {
      if (starEntity.isActive) starEntity.isActive = false;
      return;
    }
    // It burns up: thickest in the middle of its run, gone at the end.
    const thick = 1.2 * Math.sqrt(Math.sin(Math.PI * Math.min(1, star.t * 1.02)));
    quatFromUnitVectors3D(starQuat, [0, 0, 1], [d[0] / length, d[1] / length, d[2] / length]);
    const t = starEntity.transform;
    t.setPosition(px + (head[0] + tail[0]) * 0.5 * STAR_DISTANCE, py + (head[1] + tail[1]) * 0.5 * STAR_DISTANCE, pz + (head[2] + tail[2]) * 0.5 * STAR_DISTANCE);
    t.setRotationQuaternion(starQuat[0], starQuat[1], starQuat[2], starQuat[3]);
    t.setScale(thick, thick, length * STAR_DISTANCE);
    if (!starEntity.isActive) starEntity.isActive = true;
  }

  /** `amount` 0..1; the bow stands opposite `sun` (the unit direction to it), centred on the eye. */
  function setRainbow(amount, sun, view) {
    const on = amount > 0.01 && Boolean(view);
    if (bowRoot.isActive !== on) bowRoot.isActive = on;
    if (!on) return;
    const [px, py, pz] = view.position;
    bowRoot.transform.setPosition(px - sun[0] * BOW_DISTANCE, py - sun[1] * BOW_DISTANCE, pz - sun[2] * BOW_DISTANCE);
    quatFromUnitVectors3D(bowQuat, [0, 1, 0], sun);
    bowRoot.transform.setRotationQuaternion(bowQuat[0], bowQuat[1], bowQuat[2], bowQuat[3]);
    for (const material of bowMaterials) material.opacity = BOW_OPACITY * amount;
  }

  /**
   *   hour   time of day          p        weather numbers (weatherParams, plus any gust in `wind`)
   *   ctx    { air: 0..1 how high the viewpoint is, groundY: height of the ground under the player,
   *            beam: { x, y, z } where the driven vehicle's headlight is, or null,
   *            view: { position, target } of the camera, fx: eventEffects() - both optional }
   * Returns the look that was applied.
   */
  function apply(hour, p, ctx) {
    const fx = ctx.fx || { flash: 0, star: null, rainbow: 0 };
    const look = flashLook(skyLook(hour, p), fx.flash);
    lights.sun.direction = look.keyDirection;
    lights.sun.intensity = look.key;
    lights.sun.color = look.keyColor;
    lights.fill.intensity = look.fill;
    scene.ambientShIntensity = look.sky;
    scene.environmentIntensity = look.environment;
    scene.exposure = look.exposure;
    scene.sky = {
      ...baseSky,
      sunDirection: look.sunDirection,
      turbidity: look.turbidity,
      rayleigh: look.rayleigh,
      mieCoefficient: look.mie,
      mieDirectionalG: look.mieG,
      // Under the horizon, past where the sea is drawn, the sky shows this: the haze, so the two meet.
      groundColor: look.fogColor,
      clouds: {
        ...baseSky.clouds, enabled: true, coverage: look.cloudCover, density: p.density, speed: 0.3 + 1.8 * p.wind,
        color: look.cloudColor, shadowColor: look.cloudShade, silverLining: look.cloudSilver,
      },
    };
    scene.shadows = { ...scene.shadows, darkness: look.shadowDarkness };
    // From the air the haze opens up, in proportion to what the weather allows on the ground.
    scene.fog = {
      enabled: true,
      mode: 'linear',
      color: look.fogColor,
      near: look.fogNear * (1 + 1.45 * ctx.air),
      far: look.fogFar * (1 + ctx.air),
    };

    for (const [fx, amount] of [[rain, p.rain], [snow, p.snow]]) {
      const on = amount > 0.03;
      if (fx.entity.isActive !== on) fx.entity.isActive = on;
      if (!on) continue;
      fx.comp.opacity = fx.opacity * amount;
      fx.comp.groundY = ctx.groundY;
      fx.comp.wind = [1.2 + 6 * p.wind, 0.5 + 2.5 * p.wind];
    }
    setCover(p.cover);
    wetRoad(p.wet);
    setLamps(look.lamps);
    setWind(p.wind);
    setStar(fx.star, ctx.view);
    setRainbow(fx.rainbow, look.sunDirection, ctx.view);

    const beam = look.lamps > 0.05 ? ctx.beam : null;
    if (headEntity.isActive !== Boolean(beam)) headEntity.isActive = Boolean(beam);
    if (beam) {
      headEntity.transform.setPosition(beam.x, beam.y, beam.z);
      headlight.intensity = HEADLIGHT_INTENSITY * look.lamps;
    }
    return look;
  }

  return { apply };
}
