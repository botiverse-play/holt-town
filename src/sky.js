// Time of day and weather, applied to the engine: the sun and moon, the physical sky and its clouds, the
// haze, precipitation (the engine's camera-wrapped WeatherRenderer3D), the wet road, lamps and lit details
// at night, wind in the trees. The numbers come from src/logic/weather.js.
import { MeshRenderer, PhysicalMaterial3D, PointLight, WeatherRenderer3D, createSphereGeometry } from '@holtjs/stage/entity';
import { skyLook } from './logic/weather.js';
import { coverTerrain } from './world.js';

const LAMP_COLOR = 0xffc68a;
/** Point-light intensity of a street lamp fully on, and how far it reaches (m). */
const LAMP_INTENSITY = 26;
const LAMP_RANGE = 17;
/** Warm glow given to the kits' accent parts (signs, panes, trim) at night. */
const GLOW_COLOR = 0xffb25a;
const GLOW_INTENSITY = 0.12;
/** Lying snow is shown in this many steps (each one rebuilds the terrain colours). */
const COVER_STEPS = 4;

/** Where the terrain shader's wet band starts, relative to the ground at y = 0 (see `wetRoad`). */
const WET_DRY = -0.6;
const WET_FULL = 0.3;

const lerp = (a, b, t) => a + (b - a) * t;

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
   *   hour   time of day          p        weather numbers (weatherParams)
   *   ctx    { air: 0..1 how high the viewpoint is, groundY: height of the ground under the player,
   *            beam: { x, y, z } where the driven vehicle's headlight is, or null }
   * Returns the look that was applied.
   */
  function apply(hour, p, ctx) {
    const look = skyLook(hour, p);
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
      turbidity: p.turbidity,
      clouds: { ...baseSky.clouds, enabled: true, coverage: p.clouds, density: p.density, speed: 0.3 + 1.8 * p.wind },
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

    const beam = look.lamps > 0.05 ? ctx.beam : null;
    if (headEntity.isActive !== Boolean(beam)) headEntity.isActive = Boolean(beam);
    if (beam) {
      headEntity.transform.setPosition(beam.x, beam.y, beam.z);
      headlight.intensity = 30 * look.lamps;
    }
    return look;
  }

  return { apply };
}
