// Builds the town from the layout table: sky, sun, terrain, water, districts (engine scene kits), trees.
import {
  Camera,
  DirectLight,
  InstancedMeshRenderer,
  MeshRenderer,
  PhysicalMaterial3D,
  ProceduralAirshipPortRenderer3D,
  ProceduralArchiveRenderer3D,
  ProceduralCampRenderer3D,
  ProceduralCivicKitRenderer3D,
  ProceduralConservatoryRenderer3D,
  ProceduralDojoKitRenderer3D,
  ProceduralForgeRenderer3D,
  ProceduralHarborRenderer3D,
  ProceduralMarketRenderer3D,
  ProceduralObservatoryRenderer3D,
  ProceduralPagodaRenderer3D,
  ProceduralQuarryRenderer3D,
  ProceduralRailwayKitRenderer3D,
  ProceduralRoadsideKitRenderer3D,
  ProceduralRockRenderer3D,
  ProceduralServiceCraftRenderer3D,
  ProceduralSiegeRenderer3D,
  ProceduralTransitRenderer3D,
  ProceduralTreeRenderer3D,
  ProceduralUrbanBlockRenderer3D,
  TerrainRenderer3D,
  WaterRenderer3D,
  createBoxGeometry,
  createProceduralStudioHdr3D,
  projectHdrToSh3D,
} from '@holtjs/stage/entity';
import {
  WORLD,
  buildSplatMap,
  crosswalkStripes,
  flattenPieces,
  footprintOf,
  groundHeight,
  pieceColliders,
  scatterTrees,
} from './logic/layout.js';
import { FILL_DIRECTION, LIGHT, SUN_DIRECTION } from './logic/light.js';

/** Kit id in the layout table -> engine component. Add a row here to make a new kit placeable. */
export const KIT_COMPONENTS = {
  harbor: ProceduralHarborRenderer3D,
  market: ProceduralMarketRenderer3D,
  pagoda: ProceduralPagodaRenderer3D,
  railway: ProceduralRailwayKitRenderer3D,
  camp: ProceduralCampRenderer3D,
  civic: ProceduralCivicKitRenderer3D,
  transit: ProceduralTransitRenderer3D,
  roadside: ProceduralRoadsideKitRenderer3D,
  forge: ProceduralForgeRenderer3D,
  observatory: ProceduralObservatoryRenderer3D,
  quarry: ProceduralQuarryRenderer3D,
  conservatory: ProceduralConservatoryRenderer3D,
  archive: ProceduralArchiveRenderer3D,
  'airship-port': ProceduralAirshipPortRenderer3D,
  'urban-block': ProceduralUrbanBlockRenderer3D,
  dojo: ProceduralDojoKitRenderer3D,
  siege: ProceduralSiegeRenderer3D,
  'service-craft': ProceduralServiceCraftRenderer3D,
  rock: ProceduralRockRenderer3D,
};

/** Ground-level haze on a clear day. The weather and the height of the viewpoint change it every frame (src/sky.js). */
export const FOG = { enabled: true, mode: 'linear', color: 0xcfe4f2, near: 90, far: 330 };
/** Far clip plane: beyond the furthest fog distance, so the whole town and bay draw from the air. */
export const CAMERA_FAR = 700;


export function setupEnvironment(scene) {
  const hdr = createProceduralStudioHdr3D(128, 64, 'studio');
  scene.environmentMap = hdr;
  // Light balance: see src/logic/light.js. A sun of 2.5 under a sky of 1.05 was a fifth of the light on the
  // ground and its shadow a 2.5 % dip in brightness after tone mapping: there, and invisible. The sun now
  // carries most of the light and the exposure comes down so the lit ground is not washed out.
  // (The environment map lights nothing diffusely once an SH is set: it is reflections only.)
  scene.environmentIntensity = LIGHT.environment;
  scene.ambientSh = projectHdrToSh3D(hdr);
  scene.ambientShIntensity = LIGHT.sky;

  scene.background = 0x7db7e8;
  scene.horizonColor = 0xd9ecf7;
  scene.exposure = LIGHT.exposure;
  scene.floor = { enabled: false };
  scene.sky = {
    enabled: true,
    mode: 'physical',
    sunDirection: SUN_DIRECTION,
    turbidity: 2.2,
    rayleigh: 1.3,
    groundColor: 0x6f9a63,
    clouds: { enabled: true, coverage: 0.42, density: 0.6, speed: 0.6 },
  };
  scene.fog = { ...FOG };
  scene.shadows = {
    enabled: true,
    cascades: 2,
    frustumSize: 20,
    cascadeSplitRatio: 4.2,
    near: 0.5,
    far: 140,
    // In units of the light's depth range (far - near): 0.0018 is 25 cm along the light, enough for the 4 cm
    // texels of the near cascade (self-shadowing starts below 0.001); the old 0.004 was 56 cm.
    bias: 0.0018,
    darkness: LIGHT.shadowDarkness,
    snapToTexels: true,
    focusTarget: [0, 0, 0],
  };
  scene.bloom = { enabled: false };

  const sun = scene.createRootEntity('Sun').addComponent(DirectLight);
  sun.direction = SUN_DIRECTION;
  sun.color = 0xfff1d8;
  sun.intensity = LIGHT.sun;
  sun.castShadow = true;

  // An explicit soft fill keeps the engine from adding its own default fill light.
  const fill = scene.createRootEntity('SkyFill').addComponent(DirectLight);
  fill.direction = FILL_DIRECTION;
  fill.color = 0xa9c8ee;
  fill.intensity = LIGHT.fill;
  fill.castShadow = false;

  const camEntity = scene.createRootEntity('FollowCamera');
  const camera = camEntity.addComponent(Camera);
  camera.fovDeg = 52;
  camera.near = 0.2;
  camera.far = CAMERA_FAR;
  return { camera, camEntity, sun, fill };
}

const TERRAIN_RANGE = { minHeight: -12, maxHeight: 40 };
// The four terrain layers are re-themed: sand -> asphalt, rock -> paving stone, snow -> gravel path.
const TERRAIN_COLORS = { sandColor: 0x62656d, grassColor: 0x6fa554, rockColor: 0xbfb39d, snowColor: 0xd8c7a0 };
/** How far lying snow takes each layer toward white: it settles on grass before it does on the road. */
const SNOW_TAKES = { sandColor: 0.35, grassColor: 0.75, rockColor: 0.5, snowColor: 0.6 };

function terrainColors(cover) {
  const out = {};
  for (const [key, color] of Object.entries(TERRAIN_COLORS)) {
    const k = cover * SNOW_TAKES[key];
    const ch = (shift) => Math.round(((color >> shift) & 0xff) * (1 - k) + (shift === 0 ? 250 : 244) * k);
    out[key] = (ch(16) << 16) | (ch(8) << 8) | ch(0);
  }
  return out;
}

/**
 * Whiten the ground for lying snow, `cover` 0..1. This rebuilds the terrain's colour atlas (some tens of
 * milliseconds), so call it for a few steps of cover, not every frame.
 */
export function coverTerrain(terrain, cover) {
  // The height range has to be passed again: left out, configure() derives a new one from the heights.
  terrain.configure({ ...TERRAIN_RANGE, ...terrainColors(cover) });
}

function buildTerrain(scene) {
  const n = WORLD.cells;
  const cell = WORLD.size / (n - 1);
  const half = WORLD.size / 2;
  const heights = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      heights[r * n + c] = groundHeight(-half + c * cell, -half + r * cell);
    }
  }
  const res = 512;
  const terrain = scene.createRootEntity('Ground').addComponent(TerrainRenderer3D);
  terrain.configure({
    rows: n,
    cols: n,
    cellSize: cell,
    heights,
    ...TERRAIN_RANGE,
    skirtDepth: 3,
    detailRepeat: 0.3,
    castShadow: false,
    ...terrainColors(0),
    splatMap: {
      width: res,
      height: res,
      data: buildSplatMap(res),
      version: 1,
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    },
  });
  return terrain;
}

function buildWater(scene) {
  const entity = scene.createRootEntity('Sea');
  entity.transform.setPosition(0, WORLD.waterY, 170);
  return entity.addComponent(WaterRenderer3D).configure({
    width: 520,
    depth: 220,
    segmentsX: 96,
    segmentsZ: 48,
    shallowColor: 0x4fd3cf,
    deepColor: 0x0f4f86,
    opacity: 0.94,
    waveAmplitude: 0.07,
    waveFrequency: 0.55,
    waveSteepness: 0.35,
  });
}

function buildStripes(scene) {
  const stripes = crosswalkStripes();
  const entity = scene.createRootEntity('Crosswalks');
  const imr = entity.addComponent(InstancedMeshRenderer);
  const paint = new PhysicalMaterial3D({ color: 0xf1efe6, roughness: 0.85, metalness: 0 });
  imr.configure(createBoxGeometry(1, 0.03, 1), paint, stripes.length, 0);
  stripes.forEach((s, i) => {
    imr.setMatrixAt(i, [s.sx, 0, 0, 0, 0, 1, 0, 0, 0, 0, s.sz, 0, s.x, 0.02, s.z, 1]);
  });
  imr.count = stripes.length;
  imr.castShadow = false;
}

/** Pieces that are lamps, by preset name; the mesh shader on the fallback backend takes twelve point lights. */
const LAMP_PRESETS = /lamp|lantern|beacon/;
const MAX_LAMPS = 10;

/**
 * Instantiate every piece of the layout table.
 * Returns colliders (from the real generated geometry), the per-signal accent materials and animated pieces.
 */
function buildDistricts(scene) {
  const root = scene.createRootEntity('Districts');
  const colliders = [];
  const signalMaterials = { NS: [], EW: [] };
  const floaters = [];
  const operables = {};
  const lamps = [];
  const sharedMaterials = new Map();

  for (const piece of flattenPieces()) {
    const entity = root.createChild(piece.id);
    const base = piece.onWater || piece.flat ? 0 : groundHeight(piece.x, piece.z);
    entity.transform.setPosition(piece.x, base + piece.y, piece.z);
    entity.transform.setRotationEuler(0, piece.yaw, 0);
    let footprint;
    if (piece.kit === 'box') {
      const [w, h, d] = piece.size;
      const child = entity.createChild('Box');
      child.transform.setPosition(0, h / 2, 0);
      const mr = child.addComponent(MeshRenderer);
      mr.geometry = createBoxGeometry(w, h, d);
      mr.material = new PhysicalMaterial3D({ color: piece.color, roughness: 0.6, metalness: 0.5 });
      footprint = { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 };
      piece.collide = piece.collide || 'none';
    } else {
      entity.transform.setScale(piece.s, piece.s, piece.s);
      const Component = KIT_COMPONENTS[piece.kit];
      const comp = entity.addComponent(Component);
      const opts = { preset: piece.preset, ...(piece.opts || {}) };
      if (piece.kit !== 'rock') {
        // One material pair per kit keeps the palette coherent; signal gantries get their own lamp material.
        const shared = sharedMaterials.get(piece.kit);
        if (shared) {
          opts.primaryMaterial = shared.primary;
          if (!piece.signal) opts.accentMaterial = shared.accent;
        } else {
          sharedMaterials.set(piece.kit, { primary: comp.primaryMaterial, accent: comp.accentMaterial });
        }
        if (piece.signal) {
          opts.accentMaterial = new PhysicalMaterial3D({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 2.2, roughness: 0.4 });
          signalMaterials[piece.signal].push(opts.accentMaterial);
        }
      }
      comp.configure(opts);
      footprint = footprintOf(comp.getGeometry().vertices);
      if (piece.operable) operables[piece.operable] = { entity, comp, piece, y: base + piece.y };
      // Anything that is a lamp by name gets a light at its head at night (see src/sky.js).
      if (LAMP_PRESETS.test(piece.preset || '') && lamps.length < MAX_LAMPS) {
        lamps.push({ x: piece.x, y: base + piece.y + footprint.maxY * piece.s * 0.86, z: piece.z });
      }
    }
    colliders.push(...pieceColliders(piece, footprint));
    if (piece.bob || piece.hover) {
      floaters.push({ entity, x: piece.x, y: base + piece.y, z: piece.z, yaw: piece.yaw, hover: Boolean(piece.hover), seed: floaters.length * 1.7 });
    }
  }
  const accents = [...sharedMaterials.values()].map((m) => m.accent).filter(Boolean);
  return { colliders, signalMaterials, floaters, operables, lamps, accents };
}

function buildTrees(scene) {
  const root = scene.createRootEntity('Trees');
  const colliders = [];
  const trees = [];
  for (const t of scatterTrees(64)) {
    const entity = root.createChild('Tree');
    entity.transform.setPosition(t.x, groundHeight(t.x, t.z) - 0.05, t.z);
    entity.transform.setRotationEuler(0, t.yaw, 0);
    trees.push(entity.addComponent(ProceduralTreeRenderer3D).configure({ preset: t.preset, seed: t.seed, height: t.height, buildBvh: false }));
    colliders.push({ kind: 'circle', x: t.x, z: t.z, r: 0.45, top: groundHeight(t.x, t.z) + t.height });
  }
  return { colliders, trees };
}

export function buildWorld(scene) {
  const terrain = buildTerrain(scene);
  const water = buildWater(scene);
  buildStripes(scene);
  const districts = buildDistricts(scene);
  const forest = buildTrees(scene);
  return {
    terrain,
    water,
    colliders: [...districts.colliders, ...forest.colliders],
    trees: forest.trees,
    lamps: districts.lamps,
    accents: districts.accents,
    signalMaterials: districts.signalMaterials,
    floaters: districts.floaters,
    operables: districts.operables,
  };
}

/** Boats bob on the swell, the airship sways at its mast. */
export function animateFloaters(floaters, time) {
  for (const f of floaters) {
    const t = time + f.seed;
    if (f.hover) {
      f.entity.transform.setPosition(f.x + Math.sin(t * 0.21) * 0.5, f.y + Math.sin(t * 0.5) * 0.35, f.z);
      f.entity.transform.setRotationEuler(Math.sin(t * 0.37) * 0.02, f.yaw + Math.sin(t * 0.17) * 0.05, 0);
    } else {
      f.entity.transform.setPosition(f.x, f.y + Math.sin(t * 1.3) * 0.07, f.z);
      f.entity.transform.setRotationEuler(Math.sin(t * 1.1) * 0.03, f.yaw, Math.cos(t * 0.9) * 0.045);
    }
  }
}
