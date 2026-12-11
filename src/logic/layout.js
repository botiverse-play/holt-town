// Holt Town world layout: pure data + pure helpers (no engine imports, unit-tested).
//
// Axes: +X east, +Z south, +Y up. Yaw in degrees in the tables, +yaw turns +Z toward +X.
// Every district is a row in DISTRICTS: { id, name, kit, x, z, pieces[] }.
// A piece is { preset, x, z, yaw, s, y, kit?, opts?, collide? } with x/z relative to the
// district centre. `kit` on a piece overrides the district kit (to mix kits in one block).
// collide: 'box' (default) | 'circle': one collider around the piece | 'parts': one per solid part (gates,
// canopies: what is overhead is walked under) | 'none'. All of them are measured by the engine (pieceColliders).
// deck: height (m) of a flat roof an aircraft may land on. operable: the piece is driven by the player.

export const WORLD = {
  size: 220, // terrain edge length (m)
  cells: 221, // terrain vertices per side (1 m cells)
  half: 92, // player is kept inside +-half
  quayZ: 63.6, // southern quay edge: water beyond
  waterY: -0.7,
  roadHalfWidth: 4,
  sidewalk: 2.2,
  spawn: { x: -7, z: 15, yaw: 160 },
  bikeSpawn: { x: -10, z: 11.5, yaw: 70 },
  flightHalf: 108, // the helicopter is kept inside +-flightHalf in X and north
  flightSouth: 150, // ... and this far out over the sea
};

const R = 52; // ring-road offset from the centre

/** Roads as polylines on the ground. `cars: true` segments carry the traffic loop. */
export const ROADS = [
  { id: 'avenue-ns', points: [[0, -R], [0, 60]] },
  { id: 'avenue-ew', points: [[-R, 0], [R, 0]] },
  { id: 'ring', points: [[-R, -R], [R, -R], [R, R], [-R, R], [-R, -R]] },
];

/** Gravel footpaths from the ring road out to the rim districts. */
export const PATHS = [
  { points: [[-R, -R], [-62, -62]], halfWidth: 2.2 },
  { points: [[-24, -R], [-24, -62]], halfWidth: 1.8 },
  { points: [[22, -R], [22, -60]], halfWidth: 1.8 },
  { points: [[R, -R], [62, -60]], halfWidth: 2.2 },
  { points: [[R, -10], [62, -10]], halfWidth: 2.2 },
  { points: [[R, 36], [62, 36]], halfWidth: 2.2 },
  { points: [[-R, -22], [-60, -22]], halfWidth: 2.2 },
  { points: [[-R, 26], [-62, 26]], halfWidth: 2.2 },
  { points: [[-R, 50], [-64, 50]], halfWidth: 2.2 },
  { points: [[-40, 59.5], [40, 59.5]], halfWidth: 3.6 },
];

/** Paved squares (stone layer). Centre + half extents. */
export const PLAZAS = [
  { x: -26, z: -26, hx: 18, hz: 18 }, // market square
  { x: 26, z: -26, hx: 19, hz: 19 }, // urban block
  { x: 0, z: 60.5, hx: 50, hz: 3.2 }, // quay
  { x: 62, z: -10, hx: 5, hz: 16 }, // station platform
  { x: -63, z: -22, hx: 8, hz: 24 }, // roadside forecourt
];

/** Timber decks over the water the player may walk on (top surface at `y`). */
export const DECKS = [
  { x: -14, z: 72, hx: 1.6, hz: 8.6, y: 0.22 },
  { x: 16, z: 71, hx: 1.6, hz: 7.6, y: 0.22 },
];

/**
 * Parked cars the player can drive. All of them stand off the traffic loop (see TRAFFIC_LANES):
 * on a forecourt, in a square, and on the two stretches of ring road the loop does not use.
 */
export const CARS = [
  { id: 'car-roadside', x: -58, z: -14, yaw: 180, style: 'hatch', color: 0xd9483b },
  { id: 'car-urban', x: 29, z: -21, yaw: -90, style: 'sedan', color: 0x2f6fd6 },
  { id: 'car-pagoda', x: -49.9, z: 21, yaw: 0, style: 'pickup', color: 0xe8b93a },
  { id: 'car-civic', x: 13, z: -54.1, yaw: 90, style: 'van', color: 0xf2f0ea },
];

/** Light things standing about. Anything here can be knocked over, pushed along and stacked. */
export const PROP_KINDS = {
  cone: { half: [0.17, 0.27, 0.17], mass: 2.5, color: 0xf26a1b },
  crate: { half: [0.32, 0.32, 0.32], mass: 14, color: 0xb98a55 },
  bin: { half: [0.27, 0.4, 0.27], mass: 9, color: 0x3d6b52 },
  parcel: { half: [0.2, 0.2, 0.2], mass: 4, color: 0xd9c9a3 },
};

/**
 * Where they stand: [kind, x, z, yaw (deg), tier]. Tier 1 sits on top of tier 0.
 * Cones mark the edge of the carriageway (clear of the traffic loop, which keeps to the middle);
 * crates, bins and parcels stand on the squares and the quay, off the pedestrians' walkways.
 */
export const PROPS = [
  // Roadworks on the avenue south of the junction, and on the cross street east of it.
  ['cone', 2.75, 20, 0, 0], ['cone', 2.75, 23, 0, 0], ['cone', 2.75, 26, 0, 0], ['cone', 2.75, 29, 0, 0], ['cone', 2.75, 32, 0, 0],
  ['cone', 20, 2.75, 0, 0], ['cone', 23, 2.75, 0, 0], ['cone', 26, 2.75, 0, 0],
  // A coned-off bay ahead of the saloon in the urban square, and two by the spawn.
  ['cone', 24.5, -19.4, 0, 0], ['cone', 24.5, -22.6, 0, 0],
  ['cone', -4.7, 18.5, 0, 0], ['cone', -4.7, 21, 0, 0],
  // Crates: a pile in the market square, one in the urban square, one on the quay.
  ['crate', -22, -31, 8, 0], ['crate', -21.3, -31, -5, 0], ['crate', -21.65, -31, 12, 1],
  ['crate', 22, -30, 0, 0], ['crate', 22.7, -30, 6, 0], ['crate', 22.35, -30.7, -8, 0], ['crate', 22.35, -30.2, 20, 1],
  ['crate', -15, 62.4, 4, 0], ['crate', -14.3, 62.4, -6, 0], ['crate', -14.65, 62.4, 10, 1],
  // Bins on the pavement, between the kerb and the walkway.
  ['bin', 5.1, 14, 0, 0], ['bin', -5.1, -16, 0, 0], ['bin', 16, 5.1, 0, 0], ['bin', -18, -5.1, 0, 0],
  // Goods set out in front of three market stalls.
  ['parcel', -36.1, -34.6, 5, 0], ['parcel', -36.1, -35.1, -8, 0], ['parcel', -36.1, -34.85, 15, 1],
  ['parcel', -15.9, -27.2, 0, 0], ['parcel', -15.9, -26.7, 10, 0], ['parcel', -15.9, -26.95, -12, 1],
  ['parcel', -24.3, -38.1, 7, 0], ['parcel', -23.8, -38.1, -4, 0],
].map(([kind, x, z, yaw, tier], i) => ({ id: `prop-${i}`, kind, x, z, yaw: (yaw * Math.PI) / 180, tier }));

export const DISTRICTS = [
  {
    id: 'transit', name: '中央路口', kit: 'transit', x: 0, z: 0,
    pieces: [
      // The signal lens faces local +Z (toward oncoming cars).
      { preset: 'traffic-gantry', x: -2.9, z: 7.7, yaw: 0, s: 2.0, collide: 'parts', signal: 'NS' },
      { preset: 'traffic-gantry', x: -7.7, z: -2.9, yaw: -90, s: 2.0, collide: 'parts', signal: 'EW' },
      { preset: 'bus-shelter', x: 9, z: -18, yaw: -90, s: 1.5 },
      { preset: 'subway-entrance', x: -10, z: 31, yaw: 90, s: 1.6 },
      { preset: 'toll-booth-barrier', x: -8.5, z: 47, yaw: -90, s: 1.4 },
      { preset: 'overpass-pier', x: 30, z: -58.5, yaw: 0, s: 1.5 },
    ],
  },
  {
    id: 'market', name: '集市', kit: 'market', x: -26, z: -26,
    pieces: [
      { preset: 'fountain-basin', x: 0, z: 0, s: 2.3, collide: 'circle' },
      { preset: 'awning-stall', x: -12, z: -9, yaw: 90, s: 1.7 },
      { preset: 'awning-stall', x: -12, z: 1, yaw: 90, s: 1.7 },
      { preset: 'awning-stall', x: -12, z: 11, yaw: 90, s: 1.7 },
      { preset: 'awning-stall', x: 12, z: -11, yaw: -90, s: 1.7 },
      { preset: 'awning-stall', x: 12, z: -1, yaw: -90, s: 1.7 },
      { preset: 'awning-stall', x: 2, z: -14, yaw: 0, s: 1.7 },
      { preset: 'merchant-cart', x: -4, z: 12, yaw: 40, s: 1.5 },
      { preset: 'merchant-cart', x: 8, z: 9, yaw: -70, s: 1.5 },
      { preset: 'signpost-lantern', x: 6, z: 5, s: 1.6, collide: 'circle' },
      { preset: 'signpost-lantern', x: -6, z: -6, yaw: 180, s: 1.6, collide: 'circle' },
      { preset: 'amphora-rack', x: -7, z: -14, s: 1.6 },
      { preset: 'amphora-rack', x: 13, z: 13, yaw: 90, s: 1.6 },
      { kit: 'service-craft', preset: 'delivery-scooter', x: 3, z: 15, yaw: 70, s: 1.5 },
    ],
  },
  {
    id: 'urban', name: '街区', kit: 'urban-block', x: 26, z: -26,
    pieces: [
      { preset: 'cutaway-apartment', x: -7, z: -11, yaw: 0, s: 3.2 },
      { preset: 'cutaway-apartment', x: 11, z: 6, yaw: -90, s: 3.0 },
      { preset: 'neon-storefront', x: -10, z: 9, yaw: 0, s: 2.6 },
      { preset: 'neon-storefront', x: -10, z: 2, yaw: 180, s: 2.4 },
      { preset: 'fire-escape-stair', x: 5, z: -11, yaw: 0, s: 2.6 },
      { preset: 'rooftop-hvac-watertank', x: 12, z: -12, yaw: 20, s: 2.0 },
      { preset: 'streetlamp-kiosk', x: 0, z: 14, s: 1.6 },
      { preset: 'streetlamp-kiosk', x: -1, z: -2, yaw: 90, s: 1.6 },
    ],
  },
  {
    id: 'pagoda', name: '塔院', kit: 'pagoda', x: -26, z: 26,
    pieces: [
      { preset: 'tiered-pagoda', x: -7, z: -4, s: 3.4 },
      { preset: 'torii-archway', x: 2, z: -16, s: 2.2, collide: 'parts' },
      { preset: 'bell-belfry', x: 10, z: -4, yaw: -90, s: 2.2 },
      { preset: 'stone-lantern', x: -2, z: -13, s: 1.4, collide: 'circle' },
      { preset: 'stone-lantern', x: 6, z: -13, s: 1.4, collide: 'circle' },
      { preset: 'stone-lantern', x: -16, z: 6, s: 1.4, collide: 'circle' },
      { preset: 'koi-bridge', x: 2, z: 5, yaw: 90, s: 1.8 },
    ],
  },
  {
    id: 'dojo', name: '道场', kit: 'dojo', x: -27, z: 39,
    pieces: [
      { preset: 'tatami-ring-platform', x: -8, z: 0, s: 1.7 },
      { preset: 'shoji-screen-wall', x: 10, z: 5, yaw: 0, s: 2.0 },
      { preset: 'wing-chun-dummy', x: 6, z: 1, s: 1.5, collide: 'circle' },
      { preset: 'weapon-katana-rack', x: 13, z: 1, s: 1.6 },
      { preset: 'taiko-war-drum', x: 9.5, z: -2.5, yaw: 200, s: 1.6, collide: 'circle' },
    ],
  },
  {
    id: 'conservatory', name: '花房', kit: 'conservatory', x: 26, z: 22,
    pieces: [
      { preset: 'glasshouse-pavilion', x: -7, z: -3, s: 3.0 },
      { preset: 'raised-planter', x: 8, z: -10, yaw: 90, s: 1.6 },
      { preset: 'raised-planter', x: 8, z: -3, yaw: 90, s: 1.6 },
      { preset: 'raised-planter', x: 8, z: 4, yaw: 90, s: 1.6 },
      { preset: 'sundial-birdbath', x: 14, z: -3, s: 1.6, collide: 'circle' },
      { preset: 'alembic-distillery', x: -15, z: 8, yaw: 30, s: 1.6 },
      { preset: 'apothecary-shelf', x: 15, z: -9.5, yaw: -90, s: 1.6 },
    ],
  },
  {
    id: 'archive', name: '书库', kit: 'archive', x: 27, z: 40,
    pieces: [
      { preset: 'spiral-bookcase', x: 10, z: 0, s: 2.2, collide: 'circle' },
      { preset: 'printing-press', x: 0, z: 1, yaw: 180, s: 2.0 },
      { preset: 'lectern-codex', x: -7, z: -1, yaw: 180, s: 1.6 },
      { preset: 'celestial-globe', x: -13, z: 2, s: 2.0, collide: 'circle' },
      { preset: 'chandelier-candelabra', x: 5, z: -3.5, s: 1.5, collide: 'circle' },
    ],
  },
  {
    id: 'harbor', name: '港口', kit: 'harbor', x: 0, z: 70,
    pieces: [
      { preset: 'wooden-pier', x: -14, z: 2, y: -1.2, opts: { width: 3.2, length: 17.2, height: 1.42, plankCount: 22 }, collide: 'none', onWater: true },
      { preset: 'wooden-pier', x: 16, z: 1, y: -1.2, opts: { width: 3.2, length: 15.2, height: 1.42, plankCount: 20 }, collide: 'none', onWater: true },
      { preset: 'sailboat-hull', x: -20, z: 6, y: -0.35, yaw: 8, s: 2.3, collide: 'none', onWater: true, bob: true },
      { preset: 'sailboat-hull', x: 22, z: 5, y: -0.35, yaw: 170, s: 2.0, collide: 'none', onWater: true, bob: true },
      { preset: 'sailboat-hull', x: -3, z: 14, y: -0.35, yaw: 75, s: 2.6, collide: 'none', onWater: true, bob: true },
      { preset: 'lighthouse-beacon', x: 46, z: -9.5, s: 3.6, collide: 'circle' },
      { preset: 'iron-anchor', x: -45, z: -9.5, yaw: 30, s: 1.9 },
      { preset: 'mooring-bollard', x: -24, z: -7.6, s: 1.4, collide: 'circle' },
      { preset: 'mooring-bollard', x: -6, z: -7.6, s: 1.4, collide: 'circle' },
      { preset: 'mooring-bollard', x: 6, z: -7.6, s: 1.4, collide: 'circle' },
      { preset: 'mooring-bollard', x: 26, z: -7.6, s: 1.4, collide: 'circle' },
    ],
  },
  {
    id: 'railway', name: '车站', kit: 'railway', x: 70, z: -10,
    pieces: [
      { preset: 'steam-locomotive', x: 2, z: 9, y: -0.2, yaw: 0, s: 1.8 },
      { preset: 'passenger-coach', x: 2, z: -0.5, y: -0.12, yaw: 0, s: 1.8 },
      { preset: 'passenger-coach', x: 2, z: -9.8, y: -0.12, yaw: 0, s: 1.8 },
      { preset: 'station-canopy-clock', x: -9, z: 0, yaw: 90, s: 1.7, collide: 'parts' },
      { preset: 'lattice-signal-gantry', x: 2, z: 22, s: 1.5, collide: 'parts' },
      { preset: 'turntable-roundhouse', x: 1, z: -30, s: 2.0 },
      { kit: 'box', x: 1.05, z: -1, size: [0.16, 0.14, 44], color: 0x4b5563 },
      { kit: 'box', x: 2.95, z: -1, size: [0.16, 0.14, 44], color: 0x4b5563 },
    ],
  },
  {
    id: 'roadside', name: '公路站', kit: 'roadside', x: -68, z: -22,
    pieces: [
      { preset: 'gas-station-canopy', x: 2, z: -12, yaw: 90, s: 1.6, collide: 'parts' },
      { preset: 'auto-repair-garage', x: -3, z: 2, yaw: 90, s: 1.7, opts: { phaseDeg: 70 } },
      { preset: 'drive-thru-diner', x: -3, z: 16, yaw: 90, s: 1.6, opts: { phaseDeg: 18 } },
      { preset: 'billboard-gantry', x: 9, z: 24, yaw: 60, s: 1.4, collide: 'parts' },
      { preset: 'car-wash-tunnel', x: -4, z: -25, yaw: 90, s: 1.6 },
    ],
  },
  {
    id: 'forge', name: '铁匠铺', kit: 'forge', x: -70, z: 26,
    pieces: [
      { preset: 'blast-furnace', x: -2, z: 0, yaw: 90, s: 2.4 },
      { preset: 'waterwheel-mill', x: -3, z: -8, yaw: 0, s: 2.4 },
      { preset: 'anvil-block', x: 5, z: 3, yaw: 30, s: 1.5 },
      { preset: 'bellows-station', x: 4, z: -3, yaw: -90, s: 1.6 },
      { preset: 'crucible-cauldron', x: 0, z: 7, s: 1.6, collide: 'circle' },
    ],
  },
  {
    id: 'siege', name: '旧堡', kit: 'siege', x: -72, z: 50,
    pieces: [
      { preset: 'watchtower-brazier', x: -2, z: 0, s: 2.8, collide: 'circle' },
      { preset: 'palisade-barricade', x: -8, z: 7, yaw: 20, s: 2.0 },
      { preset: 'palisade-barricade', x: 4, z: 8, yaw: -15, s: 2.0 },
      { preset: 'trebuchet-arm', x: -9, z: -4, yaw: 110, s: 2.2 },
      { preset: 'ballista-turret', x: 5, z: -4, yaw: 80, s: 1.8 },
      { preset: 'battering-ram', x: 6, z: 3, yaw: 90, s: 1.7 },
    ],
  },
  {
    id: 'observatory', name: '观星台', kit: 'observatory', x: -68, z: -68,
    pieces: [
      { preset: 'armillary-sphere', x: 0, z: 0, s: 2.8, collide: 'circle' },
      { preset: 'brass-telescope', x: 7, z: 3, yaw: -40, s: 2.4 },
      { preset: 'orrery-planetarium', x: -7, z: 4, s: 2.2, collide: 'circle' },
      { preset: 'sundial-pedestal', x: 5, z: -6, s: 1.8, collide: 'circle' },
      { preset: 'astrolabe-monolith', x: -5, z: -7, yaw: 30, s: 2.0 },
    ],
  },
  {
    id: 'camp', name: '营地', kit: 'camp', x: -24, z: -70,
    pieces: [
      { preset: 'campfire-tripod', x: 0, z: 0, s: 1.6, collide: 'circle' },
      { preset: 'ridge-tent', x: -7, z: -4, yaw: 60, s: 2.2 },
      { preset: 'ridge-tent', x: 6, z: -6, yaw: -40, s: 2.2 },
      { preset: 'stone-well', x: 9, z: 4, s: 1.7, collide: 'circle' },
      { preset: 'work-bench', x: -6, z: 6, yaw: 20, s: 1.6 },
      { preset: 'windmill-tower', x: -15, z: -8, yaw: 150, s: 2.8, collide: 'circle' },
    ],
  },
  {
    id: 'civic', name: '市政', kit: 'civic', x: 22, z: -70,
    pieces: [
      // The deck is the top of the pad's 'H' marking (0.583 in kit units); the skids stand on it.
      { preset: 'rooftop-helipad-beacon', x: 2, z: -2, s: 2.4, deck: 1.4 },
      { kit: 'service-craft', preset: 'rescue-helicopter', x: 2, z: -2, y: 1.4, yaw: 35, s: 2.0, collide: 'none', flat: true, operable: 'heli' },
      { preset: 'newsstand-vending', x: -10, z: 6, yaw: 0, s: 1.6 },
      { preset: 'phone-booth-kiosk', x: -6, z: 7.5, s: 1.5, collide: 'circle' },
      { preset: 'fire-hydrant-callbox', x: 11, z: 6, s: 1.3 },
      { preset: 'police-barricade-lightbar', x: -11, z: -4, yaw: 75, s: 1.5 },
      { kit: 'service-craft', preset: 'ambulance-van', x: 12, z: -2, yaw: 10, s: 1.6 },
    ],
  },
  {
    id: 'quarry', name: '采石场', kit: 'quarry', x: 70, z: -66,
    pieces: [
      { preset: 'crane-derrick', x: 0, z: 0, yaw: 200, s: 2.8 },
      { preset: 'timber-trestle', x: -8, z: 6, yaw: 30, s: 2.2 },
      { preset: 'minecart-ore', x: -3, z: 8, yaw: 30, s: 1.7 },
      { preset: 'ore-crusher-hopper', x: 7, z: 6, s: 2.2 },
      { preset: 'signal-semaphore', x: -9, z: -3, s: 1.8, collide: 'circle' },
      { kit: 'rock', preset: 'cliff', x: 8, z: -8, s: 1.6, opts: { seed: 11 } },
      { kit: 'rock', preset: 'boulder', x: -2, z: -9, s: 1.4, opts: { seed: 12 } },
      { kit: 'rock', preset: 'slate', x: 12, z: -1, s: 1.2, opts: { seed: 13 } },
    ],
  },
  {
    id: 'airship', name: '飞艇港', kit: 'airship-port', x: 70, z: 36,
    pieces: [
      { preset: 'mooring-mast', x: 0, z: 0, s: 3.2, collide: 'circle' },
      { preset: 'zephyr-gondola', x: 0, z: 7.5, y: 6.2, yaw: 12, s: 3.0, collide: 'none', flat: true, hover: true },
      { preset: 'aether-gasometer', x: -9, z: -8, s: 2.4, collide: 'circle' },
      { preset: 'wind-turbine-tower', x: 9, z: -10, yaw: -60, s: 3.0, collide: 'circle' },
      { preset: 'boarding-gangway', x: -7, z: 7, yaw: 20, s: 2.0 },
    ],
  },
];

// ---------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------

const DEG = Math.PI / 180;

function smooth(t) {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Analytic ground height (m). Flat town, basin for the harbour, hills at the rim, a mound for the observatory. */
export function groundHeight(x, z) {
  // Harbour basin on the south side.
  const basin = smooth((z - (WORLD.quayZ + 0.4)) / 3.2);
  // Rim hills on the other three sides.
  const rim = Math.max(Math.abs(x), -z);
  const hill = smooth((rim - 88) / 20);
  const wobble = Math.sin(x * 0.13) * Math.cos(z * 0.11) * 1.6 + Math.sin((x + z) * 0.071) * 1.2;
  let h = hill * (9 + wobble);
  // Observatory mound.
  const md = Math.hypot(x + 68, z + 68);
  h += smooth(1 - md / 26) * 4.5;
  return h * (1 - basin) + basin * -4.2;
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function distToPolyline(px, pz, points) {
  let best = Infinity;
  for (let i = 0; i + 1 < points.length; i++) {
    const d = distToSegment(px, pz, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

/** Distance from a point to the nearest road centre line. */
export function distToRoad(x, z) {
  let best = Infinity;
  for (const road of ROADS) best = Math.min(best, distToPolyline(x, z, road.points));
  return best;
}

export const SURFACE = { road: 0, grass: 1, stone: 2, path: 3 };

/** Which ground layer covers a point: asphalt, grass, paving stone or gravel path. */
export function surfaceAt(x, z) {
  const dRoad = distToRoad(x, z);
  if (dRoad <= WORLD.roadHalfWidth) return SURFACE.road;
  if (dRoad <= WORLD.roadHalfWidth + WORLD.sidewalk) return SURFACE.path;
  for (const p of PLAZAS) {
    if (Math.abs(x - p.x) <= p.hx && Math.abs(z - p.z) <= p.hz) return SURFACE.stone;
  }
  for (const p of PATHS) {
    if (distToPolyline(x, z, p.points) <= p.halfWidth) return SURFACE.path;
  }
  return SURFACE.grass;
}

/** RGBA8 splat map (R road, G grass, B stone, A path), rows -Z..+Z, columns -X..+X. */
export function buildSplatMap(res) {
  const data = new Uint8Array(res * res * 4);
  const size = WORLD.size;
  for (let r = 0; r < res; r++) {
    const z = -size / 2 + ((r + 0.5) / res) * size;
    for (let c = 0; c < res; c++) {
      const x = -size / 2 + ((c + 0.5) / res) * size;
      data[(r * res + c) * 4 + surfaceAt(x, z)] = 255;
    }
  }
  return data;
}

/** Flatten the district table into world-space pieces. */
export function flattenPieces(districts = DISTRICTS) {
  const out = [];
  for (const d of districts) {
    d.pieces.forEach((p, i) => {
      out.push({
        ...p,
        id: `${d.id}:${i}`,
        district: d.id,
        kit: p.kit || d.kit,
        x: d.x + p.x,
        z: d.z + p.z,
        y: p.y || 0,
        yaw: (p.yaw || 0) * DEG,
        s: p.s || 1,
      });
    });
  }
  return out;
}

/** Room a walker needs overhead (m): a part of a piece whose underside is this far up is walked under. */
export const HEADROOM = 1.8;
/** One collider around a whole piece is drawn in this much: eaves, awnings and handles overhang what blocks. */
export const SHRINK = 0.92;

/**
 * Colliders for one placed piece from the engine's description of it in world space (`describeShape` with
 * `space: 'world'`): one collider around all of it, or with `collide: 'parts'` one over each solid part.
 * `baseY` is the height the piece stands at. Returns { walls, roofs }: a part that reaches down to head
 * height is a wall from the ground to its top (the town's colliders have no underside); a part that
 * starts above it is a roof, which only something that flies meets.
 */
export function pieceColliders(piece, shape, baseY) {
  const out = { walls: [], roofs: [] };
  const mode = piece.collide || 'box';
  if (mode === 'none') return out;
  const k = mode === 'parts' ? 1 : SHRINK;
  for (const c of shape.colliders) {
    const round = c.shape === 'cylinder';
    const bottom = round ? c.center[1] : c.min[1];
    const top = round ? bottom + c.height : c.max[1];
    const x = round ? c.center[0] : (c.min[0] + c.max[0]) / 2;
    const z = round ? c.center[2] : (c.min[2] + c.max[2]) / 2;
    const hx = (round ? c.radius : (c.max[0] - c.min[0]) / 2) * k;
    const hz = (round ? c.radius : (c.max[2] - c.min[2]) / 2) * k;
    const col =
      round || mode === 'circle'
        ? { kind: 'circle', x, z, r: Math.max(hx, hz), piece: piece.id, top }
        : { kind: 'box', x, z, hx, hz, yaw: c.yaw || 0, piece: piece.id, top };
    if (piece.deck != null) col.deck = baseY + piece.deck;
    (bottom - baseY >= HEADROOM ? out.roofs : out.walls).push(col);
  }
  return out;
}

/** Deck under a point, if any. */
export function deckAt(x, z) {
  for (const d of DECKS) {
    if (Math.abs(x - d.x) <= d.hx && Math.abs(z - d.z) <= d.hz) return d;
  }
  return null;
}

/**
 * Keep a walker on walkable ground: inside the map, and off the water unless on a deck.
 * `prev` is the last valid position (so you cannot step off the side of a pier).
 */
export function constrainToWalkable(x, z, prev) {
  x = Math.max(-WORLD.half, Math.min(WORLD.half, x));
  z = Math.max(-WORLD.half, Math.min(WORLD.half + 20, z));
  if (z <= WORLD.quayZ) return [x, z];
  if (deckAt(x, z)) return [x, z];
  if (prev && deckAt(prev.x, prev.z)) {
    // Slide along the deck edge.
    const d = deckAt(prev.x, prev.z);
    return [Math.max(d.x - d.hx, Math.min(d.x + d.hx, x)), Math.min(d.z + d.hz, z)];
  }
  return [x, WORLD.quayZ];
}

/** Keep a car's wheels on land: inside the map and north of the quay edge. `margin` is the car's reach. */
export function constrainToDrivable(x, z, margin = 0) {
  const half = WORLD.half - margin;
  return [Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(WORLD.quayZ - margin, z))];
}

/** True over the harbour water (decks and boats included: nothing there carries a vehicle). */
export function overWater(x, z) {
  return z > WORLD.quayZ;
}

/** Height the player stands at. */
export function standHeight(x, z) {
  const d = z > WORLD.quayZ ? deckAt(x, z) : null;
  return d ? d.y : Math.max(0, groundHeight(x, z));
}

/** Small deterministic PRNG (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TREE_PRESETS = ['oak', 'birch', 'pine', 'sakura', 'oak', 'pine'];

/**
 * Deterministic tree scatter on grass, away from roads, plazas, paths, water and district pieces.
 * Returns [{ x, z, preset, height, seed, yaw }].
 */
export function scatterTrees(count = 64, seed = 20260, districts = DISTRICTS) {
  const rng = createRng(seed);
  const pieces = flattenPieces(districts);
  const trees = [];
  let guard = 0;
  while (trees.length < count && guard++ < count * 60) {
    const x = (rng() * 2 - 1) * 96;
    const z = (rng() * 2 - 1) * 96;
    const preset = TREE_PRESETS[Math.floor(rng() * TREE_PRESETS.length)];
    const height = 5 + rng() * 3.5;
    const yaw = rng() * Math.PI * 2;
    if (z > WORLD.quayZ - 6) continue;
    if (surfaceAt(x, z) !== SURFACE.grass) continue;
    if (distToRoad(x, z) < WORLD.roadHalfWidth + WORLD.sidewalk + 2.5) continue;
    if (Math.hypot(x - WORLD.spawn.x, z - WORLD.spawn.z) < 6) continue;
    if (Math.hypot(x - WORLD.bikeSpawn.x, z - WORLD.bikeSpawn.z) < 6) continue;
    if (CARS.some((c) => Math.hypot(x - c.x, z - c.z) < 6)) continue;
    if (pieces.some((p) => Math.hypot(x - p.x, z - p.z) < 5 + 2.2 * p.s)) continue;
    if (trees.some((t) => Math.hypot(x - t.x, z - t.z) < 5.5)) continue;
    trees.push({ x, z, preset, height, yaw, seed: 1000 + trees.length * 37 });
  }
  return trees;
}

// ---------------------------------------------------------------------------------------
// Ambient routes
// ---------------------------------------------------------------------------------------

/** Round the corners of a polyline with short arcs so vehicles do not snap-turn. */
export function roundCorners(points, radius = 5, steps = 5) {
  const out = [points[0]];
  for (let i = 1; i + 1 < points.length; i++) {
    const [px, pz] = points[i - 1];
    const [cx, cz] = points[i];
    const [nx, nz] = points[i + 1];
    const inLen = Math.hypot(cx - px, cz - pz);
    const outLen = Math.hypot(nx - cx, nz - cz);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    const ax = cx + ((px - cx) / inLen) * r;
    const az = cz + ((pz - cz) / inLen) * r;
    const bx = cx + ((nx - cx) / outLen) * r;
    const bz = cz + ((nz - cz) / outLen) * r;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      // Quadratic Bezier through the corner.
      out.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * az + 2 * u * t * cz + t * t * bz]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

const STOP = 8.5; // stop line distance from the junction centre

/**
 * One figure-of-eight traffic loop that passes the signalised centre twice
 * (northbound on the avenue, later eastbound on the cross street).
 */
export const TRAFFIC_LANES = [
  // (It begins a little up the avenue, so that the corner onto it is a bend of the lane before it:
  // a car cannot turn on the spot where two lanes meet at a right angle.)
  { id: 'north-in', points: [[0, R - 10], [0, STOP]], signalGroup: 'NS', next: ['west-loop'] },
  {
    id: 'west-loop',
    points: roundCorners([[0, STOP], [0, -R], [-R, -R], [-R, 0], [-STOP, 0]]),
    signalGroup: 'EW',
    next: ['east-loop'],
  },
  { id: 'east-loop', points: roundCorners([[-STOP, 0], [R, 0], [R, R], [0, R], [0, R - 10]]), signalGroup: 'none', next: ['north-in'] },
];

/**
 * The cars that start on the loop. Each is built by the same factory as the parked ones (src/car.js):
 * `style` is the body, `roof` what it carries on top, `stripe` a coloured band along the flank.
 * `cruise` is the driver's own speed (m/s) where it is below the lane's.
 */
export const TRAFFIC_CARS = [
  { lane: 'north-in', dist: 6, style: 'sedan', color: 0xf4f5f7, roof: 'lightbar', stripe: 0x1f4fb0 },
  { lane: 'west-loop', dist: 30, style: 'van', color: 0x2b4a8c, roof: 'dish' },
  { lane: 'west-loop', dist: 95, style: 'hatch', color: 0xf08a24, roof: 'box', cruise: 6 },
  { lane: 'west-loop', dist: 150, style: 'van', color: 0xf7f7f2, roof: 'beacon', stripe: 0xd22b2b },
  { lane: 'east-loop', dist: 40, style: 'sedan', color: 0xf2c21a, roof: 'taxi' },
  { lane: 'east-loop', dist: 110, style: 'pickup', color: 0x3f7d5a },
];

const K = 6.6; // kerb line offset from the road centre

/**
 * Pedestrian walkways. The crossing loop circles the central junction over four zebra crossings;
 * a crossing that runs east-west walks with the EW traffic phase, and vice versa.
 */
export const WALKWAYS = [
  {
    id: 'junction',
    points: [[-K, -K], [K, -K], [K, K], [-K, K], [-K, -K]],
    loop: true,
    gates: [
      { wait: K - WORLD.roadHalfWidth - 0.4, clear: K + WORLD.roadHalfWidth + 0.6, group: 'EW' },
      { wait: 2 * K + K - WORLD.roadHalfWidth - 0.4, clear: 2 * K + K + WORLD.roadHalfWidth + 0.6, group: 'NS' },
      { wait: 4 * K + K - WORLD.roadHalfWidth - 0.4, clear: 4 * K + K + WORLD.roadHalfWidth + 0.6, group: 'EW' },
      { wait: 6 * K + K - WORLD.roadHalfWidth - 0.4, clear: 6 * K + K + WORLD.roadHalfWidth + 0.6, group: 'NS' },
    ],
  },
  { id: 'market', points: [[-9, -9], [-43, -9], [-43, -43], [-9, -43], [-9, -9]], loop: true, gates: [] },
  { id: 'quay', points: [[-38, 58.6], [38, 58.6], [38, 60.6], [-38, 60.6], [-38, 58.6]], loop: true, gates: [] },
  { id: 'garden', points: [[8, 7.6], [46.5, 7.6], [46.5, 47.5], [8, 47.5], [8, 7.6]], loop: true, gates: [] },
];

export const PEDESTRIANS = [
  { walkway: 'junction', dist: 1, speed: 1.35, look: 0 },
  { walkway: 'junction', dist: 15, speed: 1.5, look: 1 },
  { walkway: 'junction', dist: 28, speed: 1.25, look: 2 },
  { walkway: 'junction', dist: 41, speed: 1.45, look: 3 },
  { walkway: 'market', dist: 5, speed: 1.2, look: 4 },
  { walkway: 'market', dist: 50, speed: 1.4, look: 5 },
  { walkway: 'market', dist: 96, speed: 1.3, look: 1 },
  { walkway: 'quay', dist: 10, speed: 1.15, look: 2 },
  { walkway: 'quay', dist: 90, speed: 1.3, look: 0 },
  { walkway: 'garden', dist: 20, speed: 1.3, look: 3 },
  { walkway: 'garden', dist: 85, speed: 1.2, look: 5 },
];

/** Zebra stripes for the four crossings: [{ x, z, sx, sz }]. */
export function crosswalkStripes() {
  const out = [];
  const n = 5;
  for (const sign of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const o = -WORLD.roadHalfWidth + 0.8 + (i * (WORLD.roadHalfWidth * 2 - 1.6)) / (n - 1);
      out.push({ x: o, z: sign * K, sx: 0.7, sz: 2.4 }); // across the NS avenue
      out.push({ x: sign * K, z: o, sx: 2.4, sz: 0.7 }); // across the EW street
    }
  }
  return out;
}

export function polylineLength(points) {
  let len = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    len += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  }
  return len;
}
