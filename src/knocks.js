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
import { FOOT, createFootBody, resetFootBody, stepFoot } from './logic/foot.js';
import { IMPACT, KNOCK, MASS, createKnock, exchange, knockDown, riseBlend, spinFrom, throwVelocity, tickKnock } from './logic/impact.js';
import { constrainToWalkable } from './logic/layout.js';
import { createPatience, detourWish, inPathOf, stepApart, tickPatience, wishToInput } from './logic/people.js';
import { PUFF } from './logic/puffs.js';
import { PUSH, fells, meet } from './logic/push.js';

const BODY_Y = 0.66; // a standing pedestrian's hips above their feet (src/character.js)
const PLAYER_R = 0.35;
const EMPTY = [];
/** How far off the townsfolk notice something standing in their way (m). */
const SIGHT = 6;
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
  // Everyone on foot: the townsfolk, and the hero once `setHero` has brought them. Each is a body of
  // src/logic/foot.js; see `stepPeople`.
  const walkers = ambient.people.walkers;
  const people = [];
  for (const w of walkers) people.push(townsperson(w));
  let hero = null;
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

  // ---- everyone on foot ------------------------------------------------------------------------
  //
  // A person is { body, root, r, knock, figure, down, active, ... }: `body` the body on foot, `root`
  // the entity that stands where the body does, `active` false while they are not on their feet in
  // the town at all (the hero in a vehicle). The hero and the townsfolk are the same in everything
  // below; they differ in who steps the body (the player's stick in src/main.js, or `walk` here from
  // what the crowd simulation wants) and in the hooks that pose them: `rag()` the bones a jointed
  // figure is hung on, `fell()`, `carried(hips)`, `landed(x, y, z)`, `rising(u)`, `stood()`.

  /** One of the townsfolk as a person. */
  function townsperson(w) {
    const c = w.chibi;
    const root = c.root;
    const bones = [c.body, c.head, c.armL, c.armR, c.legL, c.legR];
    const from = bones.map(() => [0, 0, 0, 1]);
    const fromY = [0, 0, 0];
    w.body = createFootBody(0, 0, 0);
    w.placed = false;
    w.knock = createKnock();
    w.figure = null;
    w.speed = 0;
    w.around = { x: 1e9, z: 1e9, list: [] };
    w.patience = createPatience();
    w.way = [0, 1]; // the way they were last going
    w.forward = 0;
    return Object.assign(w, {
      root,
      active: true,
      rag: () => ({ hips: c.body, head: c.head, upper_arm_l: c.armL, upper_arm_r: c.armR, upper_leg_l: c.legL, upper_leg_r: c.legR }),
      mass: MASS.person,
      limb: 0.15,
      fell() {
        w.agent.enabled = false;
        w.blocker.x = w.blocker.z = 1e6; // out of the car's way at once, not a frame later
      },
      carried() {},
      landed() {
        for (let i = 0; i < bones.length; i++) {
          const q = bones[i].transform.rotationQuaternion;
          const f = from[i];
          f[0] = q[0];
          f[1] = q[1];
          f[2] = q[2];
          f[3] = q[3];
        }
        const b = c.body.transform.position;
        fromY[0] = b[0];
        fromY[1] = b[1];
        fromY[2] = b[2];
      },
      // Back onto their feet: every joint eases from how it lay to how it stands.
      rising(u) {
        c.body.transform.setPosition(fromY[0] * (1 - u), fromY[1] + (BODY_Y - fromY[1]) * u, fromY[2] * (1 - u));
        for (let i = 0; i < bones.length; i++) {
          const f = from[i];
          // Toward no rotation, the short way.
          const sign = f[3] < 0 ? -1 : 1;
          const x = f[0] * (1 - u);
          const y = f[1] * (1 - u);
          const z = f[2] * (1 - u);
          const ww = f[3] * (1 - u) + sign * u;
          const n = Math.hypot(x, y, z, ww) || 1;
          bones[i].transform.setRotationQuaternion(x / n, y / n, z / n, ww / n);
        }
      },
      stood() {
        const p = root.transform.position;
        w.agent._worldX = p[0];
        w.agent._worldZ = p[2];
        w.agent.vx = 0;
        w.agent.vz = 0;
        w.agent.enabled = true;
        w.placed = false;
      },
    });
  }

  /**
   * The hero joins the people of the town: `person` is { body, root, rag(), fell(), carried(hips),
   * landed(x, y, z), rising(u), stood() } (src/player.js playerPerson).
   */
  function setHero(person) {
    hero = Object.assign(person, { hero: true, r: FOOT.radius, knock: createKnock(), figure: null, down: false, active: true, speed: 0, mass: MASS.person });
    people.push(hero);
    return hero;
  }

  /**
   * Knock a person off their feet: struck by something going at (vx, vz) m/s whose middle is at
   * (fromX, fromZ). They are thrown as a jointed figure, lie a moment and get up (see `stepPeople`).
   */
  function fell(person, vx, vz, fromX, fromZ) {
    const root = person.root;
    const p = root.transform.position;
    const away = Math.hypot(p[0] - fromX, p[2] - fromZ) || 1;
    throwVelocity(vx, vz, (p[0] - fromX) / away, (p[2] - fromZ) / away, vel);
    // Struck at bumper height, below the hips: the body pitches over the bonnet.
    dir[0] = vx;
    dir[1] = 0;
    dir[2] = vz;
    at[0] = p[0];
    at[1] = p[1] + BODY_Y;
    at[2] = p[2];
    hitAt[0] = p[0] - ((p[0] - fromX) / away) * 0.3;
    hitAt[1] = p[1] + 0.4;
    hitAt[2] = p[2] - ((p[2] - fromZ) / away) * 0.3;
    computeHitImpulseTorqueAxis3D(dir, at, hitAt, UP, axis);
    const turn = Math.min(8, 1.5 + Math.hypot(vx, vz) * 0.45);
    spin[0] = axis[0] * turn;
    spin[1] = axis[1] * turn;
    spin[2] = axis[2] * turn;
    if (!person.figure) person.figure = bodies.addFigure({ root, bones: person.rag(), mass: person.mass, limbRadius: person.limb });
    person.down = true;
    person.fell();
    knockDown(person.knock);
    bodies.throwFigure(person.figure, vel, spin);
    puffs.emit(PUFF.dust, 3, p[0], p[1] + 0.3, p[2]);
  }

  /** Is this person in the way of this car, now or within the next moment? Returns the circle index or -1. */
  function struckBy(person, car) {
    const s = car.state;
    if (Math.hypot(s.vx, s.vz) < KNOCK.minSpeed) return -1;
    const p = person.root.transform.position;
    // On its roof, or it passing under a bridge they stand on: not in its way.
    if (Math.abs(p[1] - s.y) > 1.2) return -1;
    const fx = Math.sin(s.yawRad);
    const fz = Math.cos(s.yawRad);
    for (let i = 0; i < CAR_CIRCLES.length; i++) {
      if (inPathOf(p[0], p[2], person.r, s.x + fx * CAR_CIRCLES[i][0], s.z + fz * CAR_CIRCLES[i][0], CAR_CIRCLES[i][1], s.vx, s.vz, KNOCK.lookAhead)) return i;
    }
    return -1;
  }

  // What one of the townsfolk walks among: the town, the vehicles, what is fixed in the ground and what
  // is loose. (The same list src/main.js gives the hero's body.)
  let solids = EMPTY;
  const walkEnv = {
    near: null,
    groundAt,
    constrain: constrainToWalkable,
  };
  const among = [];
  /**
   * One of the townsfolk takes a step: where they want to go is the crowd simulation's (it has already
   * moved its own idea of them this frame); whether they get there is the body's, exactly as for the
   * hero. The simulation is then told where they really are.
   */
  function walk(w, dt) {
    const b = w.body;
    const ag = w.agent;
    if (!w.placed) {
      // First step, or back on their feet: the body starts where the simulation has them.
      resetFootBody(b, ag._worldX, groundAt(ag._worldX, ag._worldZ), ag._worldZ);
      w.placed = true;
      w.speed = ag.speed;
      w.root.transform.setPosition(b.x, b.y, b.z);
      return;
    }
    // The town's colliders around them, asked for again only once they have moved on a little.
    const a = w.around;
    if (Math.abs(b.x - a.x) + Math.abs(b.z - a.z) > 1) {
      a.x = b.x;
      a.z = b.z;
      a.list = collision.query(b.x, b.z, 2.6);
    }
    among.length = 0;
    for (const c of a.list) among.push(c);
    for (const c of solids) {
      const reach = c.r + 1.6;
      if (Math.abs(c.x - b.x) < reach && Math.abs(c.z - b.z) < reach) among.push(c);
    }
    for (const c of looseNear(b.x, b.z)) among.push(c);
    walkEnv.near = nearAmong;
    // Held up by something their head does not know a way round (a car across the pavement): they try
    // stepping round it, one side and then the other. Waiting at a crossing is not being held up.
    // (Their head may itself have stopped them short of it: what counts is the pace they would like.)
    const going = Math.hypot(ag.vx, ag.vz);
    const wanted = ag.isWaitingAtCrosswalk ? 0 : ag.desiredSpeed;
    const detour = tickPatience(w.patience, dt, wanted, w.speed, w.forward).mode !== 'walk';
    if (detour) {
      detourWish(w.patience, w.way[0], w.way[1], wanted, wish);
    } else if (going > wanted * 0.8) {
      // The way they go when nothing is in the way, remembered (it turns slowly) for when they have to
      // find their own way round something.
      const k = Math.min(1, dt * 1.5);
      w.way[0] += (ag.vx / going - w.way[0]) * k;
      w.way[1] += (ag.vz / going - w.way[1]) * k;
      const n = Math.hypot(w.way[0], w.way[1]) || 1;
      w.way[0] /= n;
      w.way[1] /= n;
    }
    const out = stepFoot(b, dt, detour ? wishToInput(wish[0], wish[1]) : wishToInput(ag.vx, ag.vz), walkEnv);
    walkedInto(b, out.touched, dt);
    w.speed = dt > 0 ? Math.hypot(out.dx, out.dz) / dt : 0;
    w.forward = dt > 0 ? (out.dx * w.way[0] + out.dz * w.way[1]) / dt : 0;
    ag._worldX = b.x;
    ag._worldZ = b.z;
    w.root.transform.setPosition(b.x, b.y, b.z);
  }
  const nearAmong = () => among;
  const wish = [0, 0];

  // What the townsfolk see, so that they walk round things instead of into them: the crowd simulation
  // steers clear of circles. It is shown what stands near any of them, a few times a second; seeing is
  // only for steering, and what they do walk into is the body's business (`walk`).
  const crowd = ambient.people.crowd;
  const seen = { center: [0, 0, 0], radius: 0 };
  let lookWait = 0;
  function show(x, z, r) {
    for (const w of walkers) {
      if (w.down || Math.abs(w.body.x - x) > SIGHT || Math.abs(w.body.z - z) > SIGHT) continue;
      seen.center[0] = x;
      seen.center[2] = z;
      seen.radius = r;
      crowd.addObstacle(seen);
      return;
    }
  }
  function look(dt) {
    lookWait -= dt;
    if (lookWait > 0) return;
    lookWait = 0.1;
    crowd.clearObstacles();
    for (const o of ambient.people.obstacles) crowd.addObstacle(o);
    for (const t of things) if (t.solid) show(t.collider.x, t.collider.z, t.collider.r);
    // Vehicles standing about (the simulation knows the traffic on the network by itself).
    for (const c of solids) if (!(c.car && c.car.lane)) show(c.x, c.z, c.r);
    if (hero && hero.active && !hero.down) show(hero.body.x, hero.body.z, hero.r);
  }

  /** Everyone on foot, once a frame: struck by a car, walking on, or down and getting up. */
  function stepPeople(dt, movers) {
    down = 0;
    for (const p of people) if (p.knock.phase !== 'up') down++;
    for (const p of people) {
      const k = p.knock;
      const root = p.root;
      if (k.phase === 'up') {
        if (!p.active) continue;
        let hit = false;
        if ((down < KNOCK.maxDown || p.hero) && !p.rides) {
          for (const car of movers) {
            const i = struckBy(p, car);
            if (i < 0) continue;
            const s = car.state;
            fell(p, s.vx, s.vz, s.x + Math.sin(s.yawRad) * CAR_CIRCLES[i][0], s.z + Math.cos(s.yawRad) * CAR_CIRCLES[i][0]);
            down++;
            hit = true;
            break;
          }
        }
        if (!hit && p.agent) walk(p, dt);
        continue;
      }
      const speed = k.phase === 'flying' ? bodies.figureSpeed(p.figure) : 0;
      if (k.phase === 'flying') {
        bodies.poseFigure(p.figure);
        p.carried(p.figure.position);
      }
      const ev = tickKnock(k, dt, speed);
      if (ev === 'landed') {
        // Bring the person's own origin under the body, so they get up where they lie.
        const hips = p.figure.position;
        const y = groundAt(hips[0], hips[2]);
        root.transform.setPosition(hips[0], y, hips[2]);
        bodies.poseFigure(p.figure);
        bodies.stillFigure(p.figure);
        p.landed(hips[0], y, hips[2]);
      } else if (k.phase === 'rising' || ev === 'up') {
        p.rising(ev === 'up' ? 1 : riseBlend(k), ev === 'rise');
        if (ev === 'up') {
          p.down = false;
          p.stood();
        }
      }
    }

    // Two people who have walked into each other step back out, each as far as the other: the hero is
    // slowed by someone in the way and moves them along, as they would be by the hero. (On a bicycle
    // the hero does not give way.) The walls sort out whoever is stepped into one, on their next step.
    for (let i = 0; i < people.length; i++) {
      const a = people[i];
      if (a.down || !a.active) continue;
      for (let j = i + 1; j < people.length; j++) {
        const b = people[j];
        if (b.down || !b.active) continue;
        if (Math.abs(a.body.y - b.body.y) > 1.2) continue;
        const share = a.rides ? 0 : b.rides ? 1 : 0.5;
        if (!stepApart(a.body, b.body, a.r + b.r, share)) continue;
        for (const p of [a, b]) {
          if (!p.agent) continue;
          p.agent._worldX = p.body.x;
          p.agent._worldZ = p.body.z;
          p.root.transform.setPosition(p.body.x, p.body.y, p.body.z);
        }
      }
    }
  }

  /**
   * After the bodies have moved: a loose thing that has come at someone. A crate thrown or driven at
   * them hard enough knocks them down (src/logic/push.js fells); anything else stops against them.
   */
  function thingsIntoPeople() {
    for (const t of things) {
      const box = t.body;
      if (!t.solid || !box.awake) continue;
      const v = box.velocity;
      const speed = Math.hypot(v[0], v[2]);
      if (speed < 0.3) continue;
      const c = t.collider;
      for (const p of people) {
        if (p.down || !p.active || p.rides) continue;
        const b = p.body;
        if (c.bottom > b.y + PUSH.height || c.top < b.y + 0.05) continue;
        const dx = b.x - c.x;
        const dz = b.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d > c.r + p.r || d < 1e-4) continue;
        // How fast it comes at them, along the line between the two.
        const closing = (v[0] * dx + v[2] * dz) / d - (b.vx * dx + b.vz * dz) / d;
        if (closing <= 0) continue;
        if (fells(t.mass, closing) && (down < KNOCK.maxDown || p.hero)) {
          fell(p, v[0], v[2], c.x, c.z);
          down++;
          bodies.halt(box, dx / d, dz / d, 0.3);
        } else if (v[0] * dx + v[2] * dz > 0) {
          bodies.halt(box, dx / d, dz / d, 0.1);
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
   * whether cycling; `around` the solid things people on foot walk among besides the town and what is
   * loose: the circles of every vehicle, with their tops, and what is fixed in the ground.
   */
  function update(dt, player, driven, onFoot, riding = false, around = null) {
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
    solids = around || EMPTY;
    if (hero) {
      hero.active = onFoot;
      hero.rides = riding;
      hero.speed = player.speed || 0;
    }
    look(dt);
    stepPeople(dt, movers);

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
    thingsIntoPeople();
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
    for (const p of people) if (p.knock.phase !== 'up') tally.down++;
    tally.shoved = 0;
    for (const car of cars) if (car.shoved) tally.shoved++;
    return tally;
  }

  return { shunt, update, counts, adopt, retire, bodies, props, walkers, people, setHero, fell, things, addLoose, looseNear, walkedInto };
}
