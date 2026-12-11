// Ambient life, all driven by engine sims: signalled traffic (TrafficNetwork3D: the cars themselves
// are in src/traffic.js), pedestrians that wait at the crossings (PedestrianCrowd3D: it decides where each
// wants to go; the body that goes there is the same one the hero has, see src/knocks.js) and a gull flock
// (FlockController3D).
import {
  FlockController3D,
  PedestrianAgent3D,
  PedestrianCrowd3D,
  PhysicalMaterial3D,
} from '@holtjs/stage/entity';
import { LOOKS, animateChibi, buildChibi } from './character.js';
import { PEDESTRIANS, WALKWAYS } from './logic/layout.js';
import { createTraffic } from './traffic.js';

const SIGNAL_COLORS = { green: 0x22c55e, amber: 0xf59e0b, red: 0xef4444 };

function buildPedestrians(scene, network, obstacles) {
  const hub = scene.createRootEntity('Pedestrians');
  const crowd = hub.addComponent(PedestrianCrowd3D).configure({
    trafficNetwork: network,
    autoDiscoverAgents: false,
    walkways: WALKWAYS.map((w) => ({
      id: w.id,
      points: w.points.map(([x, z]) => [x, 0, z]),
      halfWidth: 1.1,
      loop: w.loop,
      crosswalkGates: w.gates.map((g) => ({ curbWaitDistance: g.wait, clearDistance: g.clear, signalGroup: g.group })),
    })),
    obstacles,
  });
  const walkers = PEDESTRIANS.map((spec, i) => {
    const chibi = buildChibi(scene, `Walker${i}`, LOOKS[spec.look % LOOKS.length], { parent: hub, faceSize: 64, blink: false });
    const agent = chibi.root.addComponent(PedestrianAgent3D).configure({
      walkwayId: spec.walkway,
      distanceOnWalkway: spec.dist,
      preferredLateralOffset: 0.3,
      desiredSpeed: spec.speed,
      radius: 0.3,
      strideBobAmplitude: 0,
      strideSwayRollRad: 0.02,
      forwardAxis: '+z',
    });
    crowd.registerAgent(agent);
    return { chibi, agent, r: 0.3, down: false };
  });
  return { crowd, walkers, obstacles };
}

function buildBirds(scene) {
  const entity = scene.createRootEntity('Gulls');
  const flock = entity.addComponent(FlockController3D).configure({
    count: 34,
    seed: 4107,
    center: [18, 17, 62],
    spawnRadius: 9,
    spawnHeightRange: 4,
    orbitRadius: 16,
    orbitSwirlWeight: 1.2,
    boundsRadius: 46,
    minY: 9,
    maxY: 26,
    minSpeed: 4.5,
    maxSpeed: 8.5,
    maxForce: 9,
    neighborRadius: 6,
    separationRadius: 2.4,
    bankFactor: 0.16,
    agentScale: 2.4,
    castShadow: false,
    material: new PhysicalMaterial3D({ color: 0xf5f6f8, roughness: 0.7, metalness: 0 }),
    agentGeometryOptions: { wingspan: 0.62, length: 0.42, thickness: 0.08, dihedralRad: 0.24 },
  });
  for (let i = 0; i < 90; i++) flock.stepFlock(1 / 30);
  return flock;
}

/**
 * `town` is { cars, collision, wrecks? }: the list of cars (the traffic adds its own to it), the static
 * collision world, and the damage model if it exists already.
 */
export function createAmbient(scene, world, town) {
  const traffic = createTraffic(scene, town);
  if (town.wrecks) traffic.bind({ wrecks: town.wrecks });
  const obstacles = world.colliders
    .filter((c) => c.kind === 'circle' && c.r < 1.2)
    .map((c) => ({ center: [c.x, 0, c.z], radius: c.r + 0.2 }));
  const people = buildPedestrians(scene, traffic.network, obstacles);
  const birds = buildBirds(scene);
  // The pedestrians as what the player's vehicles and feet collide with. (The traffic cars are cars:
  // they are in the town's list, and collide as every car in it does.)
  const blockers = people.walkers.map((w) => ({ x: 0, z: 0, r: w.r, source: w.chibi.root, walker: w }));
  people.walkers.forEach((w, i) => (w.blocker = blockers[i]));
  const last = { NS: '', EW: '' };

  /**
   * Call after engine.update(dt): the sims have moved their agents, now dress them.
   * `who` is what the traffic has to know about the player (see `update` in src/traffic.js).
   */
  function update(dt, who) {
    // A pedestrian who has been knocked down is posed by whatever knocked them down.
    // The legs go at the pace the body really covers ground at (src/knocks.js walks it), not the pace it wants.
    for (const w of people.walkers) if (!w.down) animateChibi(w.chibi, dt, w.speed ?? w.agent.speed, 4.6);
    for (const group of ['NS', 'EW']) {
      const state = traffic.network.getSignalState(group);
      if (state !== last[group]) {
        last[group] = state;
        for (const mat of world.signalMaterials[group]) {
          mat.color = SIGNAL_COLORS[state];
          mat.emissive = SIGNAL_COLORS[state];
        }
      }
    }
    for (const b of blockers) {
      const p = b.source.transform.position;
      // Someone lying in the road is not a wall.
      const gone = b.walker && b.walker.down;
      b.x = gone ? 1e6 : p[0];
      b.z = gone ? 1e6 : p[2];
    }
    who.walkers = blockers;
    traffic.update(dt, who);
  }

  /** `vehicles`: the circles of the cars the network is moving (they push parked things aside). */
  return { traffic, people, birds, blockers, vehicles: traffic.vehicles, update };
}
