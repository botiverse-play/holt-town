// The street traffic. Every car in it is built by the same factory as the parked ones (src/car.js) and
// is in the same list: it dents, sheds parts, can be shoved and can be driven off by the player. What
// makes it traffic is a driver: an agent of the engine's TrafficNetwork3D (lanes, signals, following
// distance) on an empty entity, which the car follows with its own two axles (src/logic/traffic.js).
// A car that is hit leaves the network and is an ordinary car until its driver has brought it back; a
// car the player takes stays an ordinary car, and another joins the traffic where nobody is looking.
import { TrafficAgent3D, TrafficNetwork3D } from '@holtjs/stage/entity';
import { carBlockers, createCar, driveCar, syncCarVisual } from './car.js';
import { HELI_GROUND_RADIUS } from './heli.js';
import { DAMAGE, shouldRespawn } from './logic/damage.js';
import { CAR_FIT, parkCar } from './logic/drive.js';
import { TRAFFIC_CARS, TRAFFIC_LANES, WORLD, distToRoad, standHeight } from './logic/layout.js';
import {
  TRAFFIC, backOnLane, createDriver, createFollow, createRoute, easeOffset, isDriven, joinLane, knockDriver, nearestLane,
  outOfSight, pickSpawn, placeFollow, planAhead, projectOnLane, recoverStick, routePose, stepFollow, takeOver, tickDriver,
} from './logic/traffic.js';

const DEG = Math.PI / 180;
const HALF_LENGTH = CAR_FIT.length / 2;
const HALF_BASE = CAR_FIT.wheelbase / 2;
/** The hardest a driver brakes for something that turns up in front of them (m/s^2). */
const EMERGENCY_BRAKE = 8;
/** Nothing further from a car's middle than this can be in the strip of road its driver looks along (m). */
const IN_REACH = TRAFFIC.lookAhead + HALF_LENGTH + 4;
const OPEN = { target: 0, gap: Infinity, speed: 0 };
const open = (cruise) => {
  OPEN.speed = cruise;
  return OPEN;
};
/** How often the town counts its traffic and looks for somewhere to add a car (s). */
const CENSUS_SEC = 0.5;

/**
 * `cars` is the town's list of cars: the traffic cars are added to it (and taken out of it and put
 * back as they are cleared away and replaced). `collision` is the static world.
 */
export function createTraffic(scene, { cars, collision }) {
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
      speedLimit: TRAFFIC.cruise,
      signalGroup: lane.signalGroup,
      nextLaneIds: lane.next,
    })),
  });
  const route = createRoute(TRAFFIC_LANES);
  /** Every car that is or was traffic and stands in the town. */
  const fleet = [];
  /** Cars that have been cleared away, kept to come back as replacements. */
  const garage = [];
  const want = TRAFFIC_CARS.length;
  let built = 0;
  let wrecks = null;
  let knocks = null;
  let census = 0;

  const pose = {};
  const spot = {};
  const viewer = { x: 0, z: 0, dx: 0, dz: 0 };
  const obstacles = [];
  const others = [];
  const taken = [];
  const person = { x: 0, z: 0, r: 0.45 };
  const cycle = { x: 0, z: 0, r: 0.6 };
  const craft = { x: 0, z: 0, r: HELI_GROUND_RADIUS };
  /** Circles of the cars the network is moving, for whatever they push aside (parked cars, the helicopter). */
  const vehicles = [];

  /** Where a car can go at all when it leaves its lane to pass something: the road and the near edge of the pavement. */
  const freeAt = (x, z) => distToRoad(x, z) <= WORLD.roadHalfWidth + WORLD.sidewalk - 1 && !collision.blocked(x, z, TRAFFIC.halfWidth);

  /**
   * Stand a car on a lane with its middle `dist` metres along it: front axle on the lane ahead, the
   * body pointing at it (on a bend that is not the lane's own direction there).
   */
  function seat(car, laneId, dist) {
    const s = car.state;
    routePose(route, laneId, dist, pose);
    const { x, z } = pose;
    routePose(route, laneId, dist + HALF_BASE, pose);
    const yaw = Math.hypot(pose.x - x, pose.z - z) > 1e-3 ? Math.atan2(pose.x - x, pose.z - z) : pose.yaw;
    s.x = pose.x - Math.sin(yaw) * HALF_BASE;
    s.z = pose.z - Math.cos(yaw) * HALF_BASE;
    s.yawRad = yaw;
    s.y = standHeight(s.x, s.z);
    placeFollow(car.ai.follow, s.x, s.z, yaw, s.wheelSpinRad);
  }

  /** A new traffic car with its driver, standing on `laneId` at `dist`. Not yet in `cars`. */
  function build(look, laneId, dist) {
    routePose(route, laneId, dist, pose);
    const n = built++;
    const car = createCar(scene, { ...look, id: `traffic-${n}`, x: pose.x, z: pose.z, yaw: pose.yaw / DEG, traffic: true });
    const driver = root.createChild(`Driver${n}`);
    const agent = driver.addComponent(TrafficAgent3D).configure({
      laneId,
      distanceOnLane: dist,
      speed: 3,
      desiredSpeed: look.cruise || TRAFFIC.cruise,
      halfLength: HALF_LENGTH,
      minJamGap: 2.2,
      forwardAxis: '+z',
      routeSeed: n,
    });
    network.registerAgent(agent);
    car.ai = {
      driver: createDriver(),
      agent,
      follow: placeFollow(createFollow(), pose.x, pose.z, pose.yaw),
      cruise: look.cruise || TRAFFIC.cruise,
      /** Sideways from the lane, now and where it is heading (m, + left). */
      off: 0,
      target: 0,
      /** Braking for something the network cannot see. */
      slowing: false,
      /** Standing behind something: the place on the lane it is held at. */
      held: false,
      holdDist: 0,
      /** The lane it is driving back to. */
      back: null,
      /** Seconds it has stood since its driver gave it up, or the player left it. */
      idle: 0,
    };
    car.lane = true;
    car.moving = true;
    car.manned = true;
    car.onKnock = knocked;
    seat(car, laneId, dist);
    return car;
  }

  /** A blow has moved this car (src/knocks.js): if it was on the network, it is not any more. */
  function knocked(car) {
    const ai = car.ai;
    if (knockDriver(ai.driver)) leaveLane(car);
    ai.back = null;
    car.moving = false;
  }

  function leaveLane(car) {
    const ai = car.ai;
    ai.agent.enabled = false;
    ai.off = 0;
    ai.target = 0;
    ai.held = false;
    car.lane = false;
    car.moving = false;
    car.braking = false;
    // The body was following the lane: nothing was sliding or turning by itself.
    car.state.lateralSlipSpeed = 0;
  }

  /** Put a car on the network at a place on a lane, `off` metres to the side of it, as it stands. */
  function enterLane(car, laneId, dist, off, speed) {
    const ai = car.ai;
    const s = car.state;
    ai.agent.enabled = true;
    ai.agent.configure({ laneId, distanceOnLane: dist, speed: Math.max(0, speed), desiredSpeed: ai.cruise });
    placeFollow(ai.follow, s.x, s.z, s.yawRad, s.wheelSpinRad);
    ai.follow.steer = s.steerAngleRad;
    ai.off = off;
    ai.target = 0;
    ai.held = false;
    ai.idle = 0;
    joinLane(ai.driver);
    car.manned = true;
    car.lane = true;
    car.moving = true;
    car.hazard = false;
  }

  /** Whether a car may join `laneId` at `dist` without landing on another one. */
  function roomOnLane(car, laneId, dist) {
    for (const o of fleet) {
      if (o === car || !o.lane) continue;
      const a = o.ai.agent;
      if (a.laneId === laneId && Math.abs(a.distanceOnLane - dist) < CAR_FIT.length + 3) return false;
      if (Math.hypot(o.state.x - car.state.x, o.state.z - car.state.z) < CAR_FIT.length + 1.5) return false;
    }
    return true;
  }

  // ---- a car on its lane ----------------------------------------------------------------------------

  function driveOnLane(car, dt) {
    const ai = car.ai;
    const a = ai.agent;
    const s = car.state;
    // The network has just moved the agent. Held behind something it must not creep: put it back.
    if (ai.held) {
      a.distanceOnLane = ai.holdDist;
      a.speed = 0;
    }
    ai.off = easeOffset(ai.off, ai.target, a.speed * dt);
    routePose(route, a.laneId, a.distanceOnLane + HALF_BASE, pose);
    // (The network's own acceleration, or the braking done here for something it cannot see.)
    const f = stepFollow(ai.follow, pose.x + Math.cos(pose.yaw) * ai.off, pose.z - Math.sin(pose.yaw) * ai.off, dt, ai.slowing ? -5 : a.lastAcceleration);
    s.x = f.x;
    s.z = f.z;
    s.yawRad = f.yaw;
    s.y = standHeight(f.x, f.z);
    s.forwardSpeed = f.speed;
    s.vx = Math.sin(f.yaw) * f.speed;
    s.vz = Math.cos(f.yaw) * f.speed;
    s.yawRateRadPerSec = f.yawRate;
    s.steerAngleRad = f.steer;
    s.wheelSpinRad = f.spin;
    s.chassisRollRad = f.roll;
    s.chassisPitchRad = f.pitch;
    s.lateralSlipSpeed = 0;

    // What the network cannot see: slow down for it, stop behind it, or go around it. This sets the
    // agent up for the network's next step.
    // (Most of the time nothing is anywhere near: then there is nothing to plan.)
    let near = ai.off !== 0 || ai.target !== 0;
    for (let i = 0; i < obstacles.length && !near; i++) near = Math.abs(obstacles[i].x - s.x) < IN_REACH && Math.abs(obstacles[i].z - s.z) < IN_REACH;
    const plan = near ? planAhead(route, a.laneId, a.distanceOnLane, ai.off, ai.target, obstacles, freeAt, ai.cruise) : open(ai.cruise);
    ai.target = plan.target;
    // Too fast for what is ahead: the braking is done here, as hard as a driver can (the network would
    // stand the car on its nose if it were just told a lower speed), and the network is asked to hold.
    const slowing = a.speed > plan.speed + 0.05;
    if (slowing) a.speed = Math.max(plan.speed, a.speed - EMERGENCY_BRAKE * dt);
    a.desiredSpeed = Math.max(0.2, slowing ? a.speed : plan.speed);
    ai.held = plan.speed === 0 && a.speed < 0.05;
    if (ai.held) ai.holdDist = a.distanceOnLane;
    ai.slowing = slowing;
    car.braking = slowing || ai.held || a.isBraking;

    // Running into a car that is not traffic is a crash like any other: the driver is out of it, and
    // src/knocks.js shares the blow out when the car slides into it on the next step.
    if (f.speed > TRAFFIC.bumpSpeed) {
      const fx = Math.sin(f.yaw);
      const fz = Math.cos(f.yaw);
      for (const mine of carBlockers(car)) {
        for (const o of obstacles) {
          if (!o.car) continue;
          const dx = o.x - mine.x;
          const dz = o.z - mine.z;
          const d = Math.hypot(dx, dz);
          if (d < mine.r + o.r + 0.03 && d > 1e-4 && ((dx * fx + dz * fz) / d) * f.speed > TRAFFIC.bumpSpeed) {
            car.shoved = true;
            knocked(car);
            return;
          }
        }
      }
    }
    syncCarVisual(car, dt, true);
  }

  // ---- a car whose driver is getting it back ----------------------------------------------------------

  function driveBack(car, dt, walkers) {
    const ai = car.ai;
    const s = car.state;
    if (!ai.back) ai.back = nearestLane(route, s.x, s.z, {}).laneId;
    const lane = route.byId.get(ai.back);
    const fx = s.x + Math.sin(s.yawRad) * HALF_BASE;
    const fz = s.z + Math.cos(s.yawRad) * HALF_BASE;
    projectOnLane(lane, fx, fz, spot);
    others.length = 0;
    for (const o of cars) if (o !== car) others.push(...carBlockers(o));
    for (const w of walkers) others.push(w);
    if (backOnLane(spot.lateral, s.yawRad - spot.yaw) && s.forwardSpeed > -0.3) {
      const dist = Math.max(0, spot.dist - HALF_BASE);
      if (roomOnLane(car, lane.id, dist)) return { lane: lane.id, dist, off: spot.lateral };
      // On the lane, but another car is passing: let it by.
      driveCar(car, dt, { x: 0, y: 0 }, collision, others, 1);
      car.contact.speed = 0;
      return null;
    }
    routePose(route, lane.id, spot.dist + TRAFFIC.recoverAim, pose);
    driveCar(car, dt, recoverStick(ai.driver, s.x, s.z, s.yawRad, s.forwardSpeed, pose.x, pose.z), collision, others, 0);
    // At this pace a touch is a touch.
    car.contact.speed = 0;
    return null;
  }

  // ---- clearing away and replacing ------------------------------------------------------------------

  /** Take a car out of the town and keep it for later. */
  function retire(car) {
    const i = cars.indexOf(car);
    if (i >= 0) cars.splice(i, 1);
    fleet.splice(fleet.indexOf(car), 1);
    car.ai.agent.enabled = false;
    car.lane = false;
    car.moving = false;
    car.manned = false;
    car.hazard = false;
    parkCar(car.state);
    car.root.isActive = false;
    car.marker.root.isActive = false;
    if (knocks) knocks.retire(car);
    garage.push(car);
  }

  /** Put a car into the town as traffic at `place` (see `pickSpawn`). */
  function launch(car, place) {
    car.root.isActive = true;
    // New again: parts, dents, paint, damage. (Cars made before the wrecks exist are adopted by them.)
    if (wrecks && car.damage) wrecks.renew(car, true, { x: place.x, z: place.z, yaw: place.yaw / DEG });
    else if (wrecks) wrecks.adopt(car);
    if (knocks && !car.pushers) knocks.adopt(car);
    seat(car, place.laneId, place.dist);
    cars.push(car);
    fleet.push(car);
    enterLane(car, place.laneId, place.dist, 0, car.ai.cruise * 0.6);
  }

  /** Once in a while: clear away what nobody will drive again, and make the traffic up to its number. */
  function takeCensus(player, mountId) {
    let driven = 0;
    let oldest = null;
    for (let i = fleet.length - 1; i >= 0; i--) {
      const car = fleet[i];
      const d = car.ai.driver;
      if (isDriven(d)) {
        driven++;
        continue;
      }
      if (car.id === mountId) continue;
      const s = car.state;
      const hidden = outOfSight(s.x, s.z, viewer);
      if (car.wrecked) {
        // A wreck goes the way the parked cars' wrecks do: after a while, sooner once the player is far off.
        if (shouldRespawn(car.damage, Math.hypot(player.x - s.x, player.z - s.z))) retire(car);
      } else if (d.mode === 'stalled') {
        if (hidden && car.ai.idle >= TRAFFIC.clearSec) retire(car);
      } else if (hidden && (!oldest || car.ai.idle > oldest.ai.idle)) {
        oldest = car;
      }
    }
    if (driven >= want) return;
    // Too many left standing about: the one that has stood longest goes, if nobody can see it.
    if (!garage.length && fleet.length >= want + TRAFFIC.maxLeft) {
      if (!oldest) return;
      retire(oldest);
    }
    taken.length = 0;
    for (const c of cars) taken.push(c.state);
    taken.push(player);
    const place = pickSpawn(route, taken, viewer);
    if (!place) return;
    const car = garage.pop() || build(TRAFFIC_CARS[built % TRAFFIC_CARS.length], place.laneId, place.dist);
    launch(car, place);
  }

  // ---- every frame ------------------------------------------------------------------------------------

  /**
   * After the engine has stepped the network.
   *   who { player: { x, y, z }, mode, mountId, bike, heli, eye, walkers }: the player and what they
   *       are in (src/logic/mount.js), the bicycle and the helicopter, where the camera is ([x, y, z])
   *       and the pedestrians' circles
   */
  function update(dt, who) {
    const { player, mode, mountId } = who;
    viewer.x = who.eye ? who.eye[0] : player.x;
    viewer.z = who.eye ? who.eye[2] : player.z;
    viewer.dx = player.x - viewer.x;
    viewer.dz = player.z - viewer.z;

    // The player gets into a traffic car: its driver is gone, it is the player's car now.
    for (const car of fleet) {
      if (car.id !== mountId || car.ai.driver.mode === 'free') continue;
      if (car.lane) leaveLane(car);
      takeOver(car.ai.driver);
      car.manned = false;
      car.moving = false;
      car.hazard = false;
      car.ai.back = null;
    }

    // Everything on the ground that the network knows nothing about.
    obstacles.length = 0;
    for (const c of cars) if (!c.lane) obstacles.push(...carBlockers(c));
    if (mode === 'foot') {
      person.x = player.x;
      person.z = player.z;
      obstacles.push(person);
    }
    if (who.bike) {
      cycle.x = who.bike.state.x;
      cycle.z = who.bike.state.z;
      obstacles.push(cycle);
    }
    if (who.heli && who.heli.state.isGrounded && who.heli.surface.kind === 'ground') {
      craft.x = who.heli.state.x;
      craft.z = who.heli.state.z;
      obstacles.push(craft);
    }

    for (const car of fleet) {
      const ai = car.ai;
      const d = ai.driver;
      if (d.mode === 'lane') {
        driveOnLane(car, dt);
        continue;
      }
      if (d.mode === 'free') {
        ai.idle = car.id === mountId ? 0 : ai.idle + dt;
        continue;
      }
      let joined = null;
      if (d.mode === 'recovering') joined = driveBack(car, dt, who.walkers || []);
      const now = tickDriver(d, dt, { moving: car.shoved, wrecked: car.wrecked, stage: car.damage ? car.damage.stage : 0, onLane: Boolean(joined) });
      if (now === 'lane') enterLane(car, joined.lane, joined.dist, joined.off, car.state.forwardSpeed);
      else if (now) {
        ai.back = null;
        ai.idle = 0;
        // Given up half way back: the car is left as it stands.
        if (now === 'stalled') parkCar(car.state);
      }
      if (d.mode === 'stalled') ai.idle += dt;
      car.moving = d.mode === 'recovering';
      car.manned = isDriven(d);
      car.hazard = d.mode === 'waiting' || d.mode === 'stalled' || d.mode === 'knocked';
    }

    vehicles.length = 0;
    for (const car of fleet) if (car.lane) vehicles.push(...carBlockers(car));

    census += dt;
    if (census >= CENSUS_SEC) {
      census = 0;
      takeCensus(player, mountId);
    }
  }

  for (const look of TRAFFIC_CARS) {
    const car = build(look, look.lane, look.dist);
    cars.push(car);
    fleet.push(car);
  }

  return {
    network,
    route,
    /** The traffic cars in the town, on the network or not. */
    fleet,
    garage,
    vehicles,
    update,
    /** Once the damage and the knocks exist (src/wrecks.js, src/knocks.js): cars built from now on join them. */
    bind(parts) {
      if (parts.wrecks) wrecks = parts.wrecks;
      if (parts.knocks) knocks = parts.knocks;
      for (const car of fleet) {
        if (wrecks && !car.damage) wrecks.adopt(car);
        if (knocks && !car.pushers) knocks.adopt(car);
      }
    },
    /** For checks and tests: how many cars the network is driving, how many stand about, how many are put away. */
    counts: () => ({
      driven: fleet.filter((c) => isDriven(c.ai.driver)).length,
      lane: fleet.filter((c) => c.lane).length,
      left: fleet.filter((c) => !isDriven(c.ai.driver)).length,
      garage: garage.length,
    }),
  };
}
