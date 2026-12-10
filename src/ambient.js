// Ambient life, all driven by engine sims: signalled traffic (TrafficNetwork3D),
// pedestrians that wait at the crossings (PedestrianCrowd3D) and a gull flock (FlockController3D).
import {
  FlockController3D,
  PedestrianAgent3D,
  PedestrianCrowd3D,
  PhysicalMaterial3D,
  ProceduralServiceCraftRenderer3D,
  TrafficAgent3D,
  TrafficNetwork3D,
} from '@holtjs/stage/entity';
import { LOOKS, animateChibi, buildChibi } from './character.js';
import { PEDESTRIANS, TRAFFIC_CARS, TRAFFIC_LANES, WALKWAYS } from './logic/layout.js';

const SIGNAL_COLORS = { green: 0x22c55e, amber: 0xf59e0b, red: 0xef4444 };

function buildTraffic(scene) {
  // Lanes are authored in world space and the sim writes local positions: keep this root at the origin.
  const root = scene.createRootEntity('Traffic');
  const network = root.addComponent(TrafficNetwork3D).configure({
    autoDiscoverAgents: false,
    greenDurationSec: 7,
    amberDurationSec: 1.6,
    allRedClearanceSec: 1.2,
    lanes: TRAFFIC_LANES.map((lane) => ({
      id: lane.id,
      points: lane.points.map(([x, z]) => [x, 0, z]),
      speedLimit: 7.5,
      signalGroup: lane.signalGroup,
      nextLaneIds: lane.next,
    })),
  });
  const cars = TRAFFIC_CARS.map((spec, i) => {
    const entity = root.createChild(`Car${i}`);
    entity.transform.setScale(spec.s, spec.s, spec.s);
    const kit = entity.addComponent(ProceduralServiceCraftRenderer3D).configure({ preset: spec.preset });
    // How long the vehicle is and which way its nose points: the engine's measured facts of the preset.
    const facts = kit.getPresetFacts();
    const halfLength = (facts.size[2] / 2) * spec.s;
    const agent = entity.addComponent(TrafficAgent3D).configure({
      laneId: spec.lane,
      distanceOnLane: spec.dist,
      speed: 3,
      desiredSpeed: spec.preset === 'delivery-scooter' ? 6 : 7.5,
      halfLength,
      minJamGap: 2.2,
      forwardAxis: facts.front,
      routeSeed: i,
    });
    network.registerAgent(agent);
    return { entity, agent, spec, halfLength, r: Math.max(0.9, halfLength * 0.72) };
  });
  return { network, cars };
}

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
  return { crowd, walkers };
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

export function createAmbient(scene, world) {
  const traffic = buildTraffic(scene);
  const obstacles = world.colliders
    .filter((c) => c.kind === 'circle' && c.r < 1.2)
    .map((c) => ({ center: [c.x, 0, c.z], radius: c.r + 0.2 }));
  const people = buildPedestrians(scene, traffic.network, obstacles);
  const birds = buildBirds(scene);
  // What the player's vehicles and feet collide with. `vehicle` / `walker` say what a blocker is, so a
  // collision can be answered in kind (src/knocks.js).
  const blockers = [
    ...traffic.cars.map((v) => ({ x: 0, z: 0, r: v.r, source: v.entity, vehicle: v })),
    ...people.walkers.map((w) => ({ x: 0, z: 0, r: w.r, source: w.chibi.root, walker: w })),
  ];
  traffic.cars.forEach((v, i) => (v.blocker = blockers[i]));
  people.walkers.forEach((w, i) => (w.blocker = blockers[traffic.cars.length + i]));
  const last = { NS: '', EW: '' };

  /** Call after engine.update(dt): the sims have moved their agents, now dress them. */
  function update(dt) {
    // A pedestrian who has been knocked down is posed by whatever knocked them down.
    for (const w of people.walkers) if (!w.down) animateChibi(w.chibi, dt, w.agent.speed, 4.6);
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
  }

  return { traffic, people, birds, blockers, update };
}
