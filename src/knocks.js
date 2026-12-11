// Things hitting things: a car into another car (both move, whether the other is parked, sliding or
// in the traffic), a car into a pedestrian (thrown, lies, gets up), anything into the loose props
// (src/props.js), the player on foot brushing past people.
// The decisions are in src/logic/impact.js; the bodies are simulated in src/bodies.js.
import { computeHitImpulseTorqueAxis3D } from '@holtjs/stage/pbr3d';
import { createBodies } from './bodies.js';
import { carBlockers, driveCar } from './car.js';
import { createProps, looseThing, outline } from './props.js';
import { CAR_CIRCLES, CAR_FIT, parkCar } from './logic/drive.js';
import { DAMAGE } from './logic/damage.js';
import { IMPACT, KNOCK, MASS, createKnock, exchange, knockDown, riseBlend, spinFrom, throwVelocity, tickKnock } from './logic/impact.js';
import { PUFF } from './logic/puffs.js';
import { meet } from './logic/push.js';

const BODY_Y = 0.66; // a standing pedestrian's hips above their feet (src/character.js)
const PLAYER_R = 0.35;
// Height of the middle of a vehicle's pushing balls: below the middle of a crate, so what is struck is
// scooped up and over rather than ploughed along.
const PUSH_Y = 0.2;
const ZERO_STICK = { x: 0, y: 0 };
const KICK = { minSpeed: 3, lift: 1, liftPerSpeed: 0.1, maxLift: 4, aside: 0.22, shoveAside: 0.6, waitSec: 0.6, touch: 0.06 };
const UP = [0, 1, 0];
/**
 * A pushed thing that covers less than `share` of the ground it is driven over for `afterSec` is held
 * by something; `forget` seconds after the last push the count starts over.
 */
const STUCK = { share: 0.3, afterSec: 0.12, forget: 0.25 };

/**
 * `ambient` is src/ambient.js (pedestrians and their blockers), `cars` every car in town (the traffic
 * is in it: src/traffic.js adds and removes cars as it goes), `wrecks` src/wrecks.js (damage and the
 * puff layer).
 */
export function createKnocks(scene, { ambient, cars, collision, groundAt, wrecks }) {
  const bodies = createBodies({ groundAt, collision });
  const props = createProps(scene, { bodies, groundAt });
  const puffs = wrecks.puffs;
  // Every loose thing: the props of the layout table, and whatever else is added (the crates of
  // src/targets.js). Cars knock all of them about alike, and so does anyone on foot.
  const things = [...props.props];
  /** Another loose thing ({ half, mass, x, y, z, yaw }): it is knocked about and pushed like the props. */
  function addLoose(spec) {
    const thing = looseThing(bodies, spec);
    things.push(thing);
    return thing;
  }
  const nearby = [];
  /**
   * The loose things around (x, z), as what someone on foot there may walk into or stand on. One shared
   * array: use it before the next call.
   */
  function looseNear(x, z, radius = 1.5) {
    nearby.length = 0;
    for (const t of things) {
      if (!t.solid) continue;
      const c = t.collider;
      const reach = radius + c.r;
      const dx = c.x - x;
      const dz = c.z - z;
      if (dx * dx + dz * dz < reach * reach) nearby.push(c);
    }
    return nearby;
  }
  /**
   * Someone on foot walked into loose things (`touched` from stepFoot, see src/logic/foot.js): at a walk
   * each is pushed along ahead of them, slower the heavier it is; at a run it is knocked away, and takes
   * some of their pace with it. `dt` is the frame the walk took.
   */
  function walkedInto(body, touched, dt) {
    if (!touched) return;
    for (const t of touched) {
      const thing = t.c.loose;
      const m = meet(thing.mass, t.closing, body.grounded);
      if (m.kind === 'push') {
        const p = thing.body.position;
        const push = (thing.push ||= { x: 0, z: 0, dx: 0, dz: 0, wait: 0, stuck: 0 });
        // Pushed the same way as a moment ago: has it given way? Against a wall or a kerb it has not, and
        // then it is leant on, not driven into what holds it (which would squeeze it up and over).
        const same = push.wait > 0 && push.dx * -t.nx + push.dz * -t.nz > 0.8;
        const gone = same ? (p[0] - push.x) * -t.nx + (p[2] - push.z) * -t.nz : 0;
        push.stuck = same && gone < m.speed * dt * STUCK.share ? push.stuck + dt : same ? Math.max(0, push.stuck - dt * 2) : 0;
        push.x = p[0];
        push.z = p[2];
        push.dx = -t.nx;
        push.dz = -t.nz;
        push.wait = STUCK.forget;
        if (push.stuck < STUCK.afterSec) bodies.drive(thing.body, -t.nx, -t.nz, m.speed);
        else push.stuck = Math.min(push.stuck, STUCK.afterSec * 2);
      } else if (m.kind === 'kick' && thing.kickWait <= 0) {
        thing.kickWait = KICK.waitSec;
        bodies.kick(thing.body, -t.nx * m.speed, m.lift, -t.nz * m.speed);
        body.pace *= m.keep;
        const p = thing.body.position;
        puffs.emit(PUFF.dust, 2, p[0], p[1], p[2]);
      }
    }
  }

  // Pushers: three balls along each car, one for the bicycle. (Someone on foot has none: see `walkedInto`.)
  const pushing = [];
  /** Give a car what it needs to knock things about. Every car in `cars` now, and any that joins later. */
  function adopt(car) {
    car.pushers = CAR_CIRCLES.map(([, r]) => bodies.addPusher(r));
    car.shoved = false;
    pushing.push(...car.pushers);
  }
  /** A car has been taken out of `cars` for now: its pushers go where they touch nothing. */
  function retire(car) {
    car.shoved = false;
    for (const p of car.pushers) bodies.movePusher(p, car.state.x, -100, car.state.z, 0, 0, 0);
  }
  for (const car of cars) adopt(car);
  ambient.traffic.bind({ knocks: { adopt, retire } });
  const walkers = ambient.people.walkers;
  for (const w of walkers) {
    w.knock = createKnock();
    w.figure = null;
    const c = w.chibi;
    w.bones = [c.body, c.head, c.armL, c.armR, c.legL, c.legR];
    w.from = w.bones.map(() => [0, 0, 0, 1]);
    w.fromY = [0, 0, 0];
  }
  const footPusher = bodies.addPusher(PLAYER_R);
  pushing.push(footPusher);
  const foot = { x: 0, z: 0, seen: false };

  const vel = [0, 0, 0];
  const spin = [0, 0, 0];
  const axis = [0, 0, 0];
  const dir = [0, 0, 0];
  const at = [0, 0, 0];
  const hitAt = [0, 0, 0];
  let down = 0;

  // ---- car into car ---------------------------------------------------------------------------

  /**
   * Call right after a car has been stepped and before its contact is turned into damage: if it
   * struck another car, both get their share of the blow. The car's own contact is rewritten to the
   * speed it actually lost, `contact.otherSpeed` to what the other gained. The other car may be
   * parked, sliding from an earlier blow, or driving along in the traffic (its driver is told).
   */
  function shunt(car) {
    const c = car.contact;
    c.otherSpeed = c.speed;
    const o = c.other;
    if (!o || c.speed <= 0 || !o.car) return;
    const s = car.state;
    const t = o.car.state;
    const m1 = MASS[car.spec.style] || 1300;
    const m2 = MASS[o.car.spec.style] || 1300;
    // The normal points from it to the car: its own speed along that closes the gap too (or opens it).
    const closing = c.speed + t.vx * c.nx + t.vz * c.nz;
    if (closing < IMPACT.minShove) return;
    const ex = exchange(m1, m2, closing);
    // The collision step stopped the car dead along the normal; it keeps what the exchange leaves it.
    const keep = c.speed - ex.own;
    s.vx -= c.nx * keep;
    s.vz -= c.nz * keep;
    s.forwardSpeed = s.vx * Math.sin(s.yawRad) + s.vz * Math.cos(s.yawRad);
    // Off-centre: the blow lands at the struck circle, the body turns about its middle.
    const rx = o.x - t.x;
    const rz = o.z - t.z;
    const torque = rz * -c.nx - rx * -c.nz; // (r x J) about +Y, J along -n
    t.vx -= c.nx * ex.other;
    t.vz -= c.nz * ex.other;
    t.yawRateRadPerSec += spinFrom(ex.impulse, torque, m2, CAR_FIT.length, CAR_FIT.width);
    o.car.shoved = true;
    if (o.car.onKnock) o.car.onKnock(o.car);
    // What each takes in damage: a wall would have been the full closing speed; against something that
    // gives way it is less by the other's share of the mass (equal masses: as bad as a wall for both).
    c.speed = Math.min(closing * 1.2, (closing * 2 * m2) / (m1 + m2));
    c.otherSpeed = Math.min(closing * 1.2, (closing * 2 * m1) / (m1 + m2));
  }

  function slideShovedCars(dt, driven) {
    for (const car of cars) {
      if (!car.shoved) continue;
      if (car === driven) {
        car.shoved = false;
        continue;
      }
      others.length = 0;
      for (const o of cars) if (o !== car) others.push(...carBlockers(o));
      for (const b of ambient.blockers) others.push(b);
      // Standing with the handbrake on: it slides on locked rear wheels and stops.
      driveCar(car, dt, ZERO_STICK, collision, others, 1);
      // What it slides into is struck in its turn: another car is shoved on, and both are damaged.
      shunt(car);
      const c = car.contact;
      if (c.speed >= DAMAGE.minImpact) {
        wrecks.hitCar(car, c.speed, c.nx, c.nz);
        if (c.other && c.other.car) wrecks.hitCar(c.other.car, c.otherSpeed, -c.nx, -c.nz);
      }
      c.speed = 0;
      const s = car.state;
      if (Math.hypot(s.vx, s.vz) < 0.2 && Math.abs(s.yawRateRadPerSec) < 0.15) {
        parkCar(s);
        car.shoved = false;
      }
    }
  }

  // ---- car into pedestrian --------------------------------------------------------------------

  function throwWalker(w, car, cx, cz) {
    const s = car.state;
    const root = w.chibi.root;
    const p = root.transform.position;
    const away = Math.hypot(p[0] - cx, p[2] - cz) || 1;
    throwVelocity(s.vx, s.vz, (p[0] - cx) / away, (p[2] - cz) / away, vel);
    // Struck at bumper height, below the hips: the body pitches over the bonnet.
    dir[0] = s.vx;
    dir[1] = 0;
    dir[2] = s.vz;
    at[0] = p[0];
    at[1] = p[1] + BODY_Y;
    at[2] = p[2];
    hitAt[0] = p[0] - ((p[0] - cx) / away) * 0.3;
    hitAt[1] = p[1] + 0.4;
    hitAt[2] = p[2] - ((p[2] - cz) / away) * 0.3;
    computeHitImpulseTorqueAxis3D(dir, at, hitAt, UP, axis);
    const turn = Math.min(8, 1.5 + Math.hypot(s.vx, s.vz) * 0.45);
    spin[0] = axis[0] * turn;
    spin[1] = axis[1] * turn;
    spin[2] = axis[2] * turn;
    if (!w.figure) {
      const c = w.chibi;
      w.figure = bodies.addFigure({
        root,
        bones: { hips: c.body, head: c.head, upper_arm_l: c.armL, upper_arm_r: c.armR, upper_leg_l: c.legL, upper_leg_r: c.legR },
        mass: MASS.person,
      });
    }
    w.agent.enabled = false;
    w.down = true;
    w.blocker.x = w.blocker.z = 1e6; // out of the car's way at once, not a frame later
    knockDown(w.knock);
    bodies.throwFigure(w.figure, vel, spin);
    puffs.emit(PUFF.dust, 3, p[0], p[1] + 0.3, p[2]);
  }

  /** Is this walker in the way of this car, now or within the next moment? Returns the circle index or -1. */
  function struckBy(w, car) {
    const s = car.state;
    const speed = Math.hypot(s.vx, s.vz);
    if (speed < KNOCK.minSpeed) return -1;
    const p = w.chibi.root.transform.position;
    const fx = Math.sin(s.yawRad);
    const fz = Math.cos(s.yawRad);
    for (let i = 0; i < CAR_CIRCLES.length; i++) {
      const cx = s.x + fx * CAR_CIRCLES[i][0];
      const cz = s.z + fz * CAR_CIRCLES[i][0];
      const dx = p[0] - cx;
      const dz = p[2] - cz;
      const reach = CAR_CIRCLES[i][1] + w.r + speed * KNOCK.lookAhead;
      // Within reach, and the car is coming at them rather than leaving.
      if (dx * dx + dz * dz < reach * reach && dx * s.vx + dz * s.vz > 0) return i;
    }
    return -1;
  }

  function stepWalkers(dt, player, onFoot, movers) {
    down = 0;
    for (const w of walkers) if (w.knock.phase !== 'up') down++;
    for (const w of walkers) {
      const k = w.knock;
      const root = w.chibi.root;
      if (k.phase === 'up') {
        let hit = false;
        if (down < KNOCK.maxDown) {
          for (const car of movers) {
            const i = struckBy(w, car);
            if (i < 0) continue;
            const s = car.state;
            throwWalker(w, car, s.x + Math.sin(s.yawRad) * CAR_CIRCLES[i][0], s.z + Math.cos(s.yawRad) * CAR_CIRCLES[i][0]);
            down++;
            hit = true;
            break;
          }
        }
        if (!hit && onFoot) {
          // On foot the player only shoulders people aside.
          const p = root.transform.position;
          const dx = p[0] - player.x;
          const dz = p[2] - player.z;
          const d = Math.hypot(dx, dz);
          const reach = w.r + PLAYER_R + 0.12;
          if (d < reach && d > 1e-4 && Math.abs(p[1] - player.y) < 1.2) {
            const push = Math.min(0.06, (reach - d) * 0.5);
            w.agent._worldX += (dx / d) * push;
            w.agent._worldZ += (dz / d) * push;
          }
        }
        continue;
      }
      const speed = k.phase === 'flying' ? bodies.figureSpeed(w.figure) : 0;
      if (k.phase === 'flying') bodies.poseFigure(w.figure);
      const ev = tickKnock(k, dt, speed);
      if (ev === 'landed') {
        // Bring the pedestrian's own origin under the body, so they get up where they lie.
        const hips = w.figure.position;
        root.transform.setPosition(hips[0], groundAt(hips[0], hips[2]), hips[2]);
        bodies.poseFigure(w.figure);
        bodies.stillFigure(w.figure);
        for (let i = 0; i < w.bones.length; i++) {
          const q = w.bones[i].transform.rotationQuaternion;
          const f = w.from[i];
          f[0] = q[0];
          f[1] = q[1];
          f[2] = q[2];
          f[3] = q[3];
        }
        const b = w.chibi.body.transform.position;
        w.fromY[0] = b[0];
        w.fromY[1] = b[1];
        w.fromY[2] = b[2];
      } else if (k.phase === 'rising' || ev === 'up') {
        // Back onto their feet: every joint eases from how it lay to how it stands.
        const u = ev === 'up' ? 1 : riseBlend(k);
        w.chibi.body.transform.setPosition(w.fromY[0] * (1 - u), w.fromY[1] + (BODY_Y - w.fromY[1]) * u, w.fromY[2] * (1 - u));
        for (let i = 0; i < w.bones.length; i++) {
          const f = w.from[i];
          // Toward no rotation, the short way.
          const sign = f[3] < 0 ? -1 : 1;
          const x = f[0] * (1 - u);
          const y = f[1] * (1 - u);
          const z = f[2] * (1 - u);
          const ww = f[3] * (1 - u) + sign * u;
          const n = Math.hypot(x, y, z, ww) || 1;
          w.bones[i].transform.setRotationQuaternion(x / n, y / n, z / n, ww / n);
        }
        if (ev === 'up') {
          const p = root.transform.position;
          w.agent._worldX = p[0];
          w.agent._worldZ = p[2];
          w.agent.vx = 0;
          w.agent.vz = 0;
          w.agent.enabled = true;
          w.down = false;
        }
      }
    }
  }

  // ---- every frame ----------------------------------------------------------------------------

  const movers = [];
  const others = [];

  /**
   * After the engine has moved traffic and pedestrians. `player` is the player ({ x, y, z });
   * `driven` the car being driven, if any; `onFoot` whether the player is walking or cycling, `riding`
   * whether cycling.
   */
  function update(dt, player, driven, onFoot, riding = false) {
    slideShovedCars(dt, driven);

    // Where everything that pushes is now.
    for (const car of cars) {
      const s = car.state;
      const fx = Math.sin(s.yawRad);
      const fz = Math.cos(s.yawRad);
      const moving = car === driven || car.shoved || car.moving;
      for (let i = 0; i < CAR_CIRCLES.length; i++) {
        bodies.movePusher(car.pushers[i], s.x + fx * CAR_CIRCLES[i][0], s.y + PUSH_Y, s.z + fz * CAR_CIRCLES[i][0], moving ? s.vx : 0, 0, moving ? s.vz : 0);
      }
    }
    if (riding) {
      const vx = foot.seen && dt > 0 ? (player.x - foot.x) / dt : 0;
      const vz = foot.seen && dt > 0 ? (player.z - foot.z) / dt : 0;
      bodies.movePusher(footPusher, player.x, player.y + 0.4, player.z, Math.abs(vx) < 12 ? vx : 0, 0, Math.abs(vz) < 12 ? vz : 0);
      foot.x = player.x;
      foot.z = player.z;
      foot.seen = true;
    } else {
      // Out of the way, straight down: a pusher wakes what it sweeps past, even on its way to nowhere.
      bodies.movePusher(footPusher, player.x, -100, player.z, 0, 0, 0);
      foot.seen = false;
    }

    movers.length = 0;
    if (driven) movers.push(driven);
    for (const car of cars) if (car.shoved && car !== driven) movers.push(car);
    stepWalkers(dt, player, onFoot, movers);

    const hits = bodies.step(dt);
    for (let i = 0; i < hits; i++) {
      const c = bodies.contacts[i];
      if (c.speed < KICK.minSpeed) continue;
      puffs.emit(PUFF.dust, 2, c.x, c.y + 0.1, c.z);
      const pusher = c.a && c.a.pusher ? c.a : c.b && c.b.pusher ? c.b : null;
      const box = pusher === c.a ? c.b : c.a;
      if (pusher && box && box.owner) kickAway(box.owner, pusher, c.speed);
    }
    // Not struck but pushed along (a vehicle pulling away with a cone lying against it): the same way out.
    for (const prop of things) {
      const box = prop.body;
      if (prop.kickWait > 0) prop.kickWait -= dt;
      if (prop.push && prop.push.wait > 0) prop.push.wait -= dt;
      // What someone on foot sees of it follows it while it moves, and once more where it comes to rest.
      if (box.awake || !prop.outlined) outline(prop);
      if (!box.awake || prop.kickWait > 0) continue;
      for (const p of pushing) {
        const pace = Math.hypot(p.velocity[0], p.velocity[2]);
        if (pace < KICK.minSpeed) continue;
        const dx = box.position[0] - p.position[0];
        const dy = box.position[1] - p.position[1];
        const dz = box.position[2] - p.position[2];
        const reach = p.radius + prop.reach + KICK.touch;
        if (dx * dx + dy * dy + dz * dz > reach * reach || dx * p.velocity[0] + dz * p.velocity[2] <= 0) continue;
        kickAway(prop, p, pace, KICK.shoveAside);
        break;
      }
    }
    props.update(dt, player);
  }

  /**
   * Struck or pushed by something that does not give way: up and aside, so it goes over or past
   * rather than being ploughed along. Aside means away from the line the pusher travels on, to the
   * side the prop is already on; `aside` is that speed as a share of `speed`.
   */
  function kickAway(prop, pusher, speed, aside = KICK.aside) {
    if (prop.kickWait > 0) return;
    prop.kickWait = KICK.waitSec;
    const pace = Math.hypot(pusher.velocity[0], pusher.velocity[2]) || 1;
    const ux = pusher.velocity[0] / pace;
    const uz = pusher.velocity[2] / pace;
    const p = prop.body.position;
    // Which side of the pusher's line the prop is on (dead ahead: decided by where the prop stood).
    const off = (p[0] - pusher.position[0]) * uz - (p[2] - pusher.position[2]) * ux;
    const sign = Math.abs(off) > 0.02 ? Math.sign(off) : (Math.round(prop.home[0] * 7 + prop.home[2] * 13) & 1 ? 1 : -1);
    const side = sign * aside * speed;
    bodies.kick(prop.body, uz * side, Math.min(KICK.maxLift, KICK.lift + KICK.liftPerSpeed * speed), -ux * side);
  }

  const tally = { props: 0, awake: 0, down: 0, pushers: 0, walls: 0, shoved: 0 };
  /** For the boot check and the tests. */
  function counts() {
    const b = bodies.counts();
    tally.props = b.boxes;
    tally.awake = b.awake;
    tally.pushers = b.pushers;
    tally.walls = b.walls;
    tally.down = 0;
    for (const w of walkers) if (w.knock.phase !== 'up') tally.down++;
    tally.shoved = 0;
    for (const car of cars) if (car.shoved) tally.shoved++;
    return tally;
  }

  return { shunt, update, counts, adopt, retire, bodies, props, walkers, things, addLoose, looseNear, walkedInto };
}
