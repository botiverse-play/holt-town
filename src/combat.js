// Fighting on foot: the attack button, the blow landing on whatever stands in its arc, and what a hit
// feels like (a few frozen frames, a knock of the camera, sparks, the struck thing flashing).
// The rules are in src/logic/combat.js; the things to hit in src/targets.js; the sparks in src/hitfx.js;
// what is held, and the slingshot's pellets, in src/weapons.js.
import { HitReaction3D, MeshRenderer, evaluateBoxRestHeight3D } from '@holtjs/stage/entity';
import { createHitFx } from './hitfx.js';
import { endPlayerStrike, startPlayerStrike } from './player.js';
import { createTargets } from './targets.js';
import { createWeapons } from './weapons.js';
import {
  CHAINS, MOVES, PROPS, addHitStop, addTrauma, aimYaw, cancelCombo, createCombo, createHitStop, createShake, hitStopDt,
  impactOf, knockDirection, meleeHits, pressAttack, shoveSpeed, stepShake, tickCombo,
} from './logic/combat.js';
import { castAim, muzzlePoint, rayPast, wayBlocked } from './logic/aim.js';
import { PROP_KINDS, standHeight } from './logic/layout.js';
import {
  WEAPONS, cancelDraw, chainOf, createDraw, drawCharge, heldWeapon, looseKick, releaseDraw, shotTarget, startDraw, stepDraw,
} from './logic/weapons.js';

const FLASH_TIME = 0.13;
/** A struck pedestrian reels for this long, then hurries off for this long (s). */
const STAGGER_TIME = 0.5;
const HURRY_TIME = 3.5;

/** The ambient pedestrians as things that can be hit: they flinch, get shoved, then hurry away. */
function createPeople(ambient) {
  return ambient.people.walkers.map((walker) => {
    const { chibi, agent } = walker;
    // The walk animation poses the body after the engine's own late update, so this one is stepped by hand.
    const reaction = chibi.root.addComponent(HitReaction3D).configure({
      stiffness: 80,
      damping: 8,
      maxAngleRad: 0.5,
      bones: [{ entity: chibi.body, weight: 1 }, { entity: chibi.head, weight: 1.3 }],
    });
    reaction.enabled = false;
    const torso = chibi.body.children.find((c) => c.name === 'Torso');
    return {
      kind: 'person', x: 0, y: 0, z: 0, r: PROPS.person.r, live: true, hitHeight: 0.8,
      walker, chibi, agent, reaction,
      shirt: torso ? torso.getComponent(MeshRenderer).material : null,
      flash: 0, lit: false, stagger: 0, hurry: 0,
      pace: agent.desiredSpeed, top: agent.maxSpeed, side: agent.preferredLateralOffset,
    };
  });
}

function hitPerson(p, dx, dz, power, point, from) {
  const { agent } = p;
  // Which side of its own path the striker stands on, so it can give that side a wide berth afterwards.
  const speed = Math.hypot(agent.vx, agent.vz);
  if (speed > 0.15) {
    const rightX = -agent.vz / speed;
    const rightZ = agent.vx / speed;
    const striker = (from.x - p.x) * rightX + (from.z - p.z) * rightZ;
    agent.preferredLateralOffset = striker > 0 ? -0.8 : 0.8;
  }
  // The crowd simulation owns where it stands: shove it by its velocity and let the simulation carry it.
  const shove = shoveSpeed(power);
  agent.maxSpeed = Math.max(p.top, shove);
  agent.vx = dx * shove;
  agent.vz = dz * shove;
  agent.desiredSpeed = p.pace * 1.55;
  p.stagger = STAGGER_TIME;
  p.hurry = HURRY_TIME;
  p.flash = FLASH_TIME;
  p.reaction.applyHit({ direction: [dx, 0, dz], hitPoint: point, strength: 3 * power });
}

function stepPerson(p, dt) {
  const pos = p.chibi.root.transform.position;
  p.x = pos[0];
  p.y = pos[1];
  p.z = pos[2];
  // Knocked flat by a car: left alone until back on its feet.
  p.live = !p.walker.down;
  if (p.stagger > 0) {
    p.stagger -= dt;
    if (p.stagger <= 0) p.agent.maxSpeed = p.top;
  }
  if (p.hurry > 0) {
    p.hurry -= dt;
    if (p.hurry <= 0) {
      p.agent.desiredSpeed = p.pace;
      p.agent.preferredLateralOffset = p.side;
    }
  }
  p.reaction.stepHitReactions(dt);
  if (p.shirt && (p.flash > 0 || p.lit)) {
    p.flash = Math.max(0, p.flash - dt);
    p.lit = p.flash > 0;
    p.shirt.emissive = p.lit ? 0xfff0cf : 0x000000;
    p.shirt.emissiveIntensity = p.lit ? 0.1 + 0.36 * (p.flash / FLASH_TIME) : 0;
  }
}

/** The loose props of src/props.js as things that can be hit: a blow wakes the body and sends it off. */
function createLoose(knocks) {
  return knocks.props.props.map((prop) => ({
    kind: 'loose', look: prop.spec.kind, x: 0, y: 0, z: 0, r: Math.max(prop.half[0], prop.half[2]) + 0.1, live: true,
    hitHeight: prop.half[1], prop, mass: PROP_KINDS[prop.spec.kind].mass,
  }));
}

function stepLoose(t) {
  const { body, half } = t.prop;
  t.x = body.position[0];
  t.y = body.position[1] - evaluateBoxRestHeight3D(body.rotation, half); // its lowest point, however it lies
  t.z = body.position[2];
}

/**
 * `player` is the body from src/player.js, `collision` the town's static collision world, `ambient` the
 * traffic and pedestrians, `knocks` the loose props and their bodies (src/knocks.js).
 * See the returned object for what the frame step calls, and when.
 */
export function createCombat({ scene, player, collision, ambient, knocks }) {
  const targets = createTargets(scene, collision, knocks);
  const people = createPeople(ambient);
  const loose = createLoose(knocks);
  const fx = createHitFx(scene);
  const weapons = createWeapons({ scene, player, collision });
  /** Everything a blow or a pellet can land on. */
  const list = [...targets.list, ...people, ...loose];
  const combo = createCombo();
  const stop = createHitStop();
  const shake = createShake();
  const clipOf = {};
  for (const [id, move] of Object.entries(MOVES)) clipOf[id] = player.hero.clips.findIndex((c) => c.name.includes(move.clip));

  const events = { strike: null, started: null, ended: false };
  const reached = [];
  const impact = { power: 0, stop: 0, trauma: 0 };
  const dir = { x: 0, z: 0 };
  const point = [0, 0, 0];
  const offset = [0, 0, 0];
  const stats = { blows: 0, hits: 0, last: null, aimed: null, charge: 0, pelletHits: 0 };
  const kick = [0, 0, 0];
  const SLING = WEAPONS.sling.ranged;
  let realDt = 0;
  let look = player.yaw;
  // Set while a ranged weapon is aimed: the crosshair's ray ({ origin, direction }), and what it is on.
  let sight = null;
  let parked = null;
  const aimed = { kind: 'none', index: -1, distance: 0, point: [0, 0, 0] };
  const castOptions = { targets: list, solids: [collision.colliders, null], groundAt: standHeight, from: 0 };
  const muzzle = [0, 0, 0];
  // The sling being drawn: the attack button is held with it in hand. `loosed` is the charge of the shot on its way out.
  const draw = createDraw();
  let loosed = 0;
  let blocked = false;

  /**
   * What the crosshair is on right now: see castAim. The same solids a pellet meets, and the same targets.
   * And whether the pellet's own way there, from beside the shoulder, is clear (`blocked`).
   */
  function castSight() {
    castOptions.solids[1] = parked;
    castOptions.from = rayPast(sight.origin, sight.direction, player.x, player.y + 1.2, player.z);
    castAim(sight.origin, sight.direction, castOptions, aimed);
    muzzlePoint(player.x, player.y, player.z, Math.atan2(sight.direction[0], sight.direction[2]), muzzle);
    blocked = wayBlocked(muzzle, aimed, castOptions) !== null;
    return aimed;
  }

  /** The ranged weapon in hand ({ speed, ... } of WEAPONS), or null. */
  function rangedHeld() {
    const id = heldWeapon(weapons.inventory);
    return id ? WEAPONS[id].ranged || null : null;
  }

  /** The combo the attack button runs now: the fists', or that of the weapon in hand. */
  const chain = () => CHAINS[chainOf(weapons.inventory)];

  /**
   * Turn and begin `id`. A blow faces the stick if it is pushed, then the nearest thing worth hitting
   * in front; a quick shot faces the stick or else the way the camera looks, then whatever it would be
   * aimed at; an aimed shot faces the crosshair.
   */
  function begin(id, move) {
    const move0 = MOVES[id];
    const pushed = move && Math.hypot(move.x, move.z) > 0.3;
    let yaw;
    if (move0.ranged && sight) {
      yaw = Math.atan2(sight.direction[0], sight.direction[2]);
    } else if (move0.ranged) {
      yaw = pushed ? Math.atan2(move.x, move.z) : look;
      const i = shotTarget(player.x, player.z, yaw, list, SLING.range, SLING.cone);
      if (i >= 0) yaw = Math.atan2(list[i].x - player.x, list[i].z - player.z);
    } else {
      yaw = aimYaw(player.x, player.y, player.z, pushed ? Math.atan2(move.x, move.z) : player.yaw, list);
    }
    startPlayerStrike(player, clipOf[id], move0.from, move0.speed, yaw);
  }

  /**
   * The attack button going down, on foot. `move` is the world-space stick ({ x, z }), so a blow can be
   * aimed. With a ranged weapon in hand it begins to draw, and the shot leaves when the button is let go
   * (`release`). Returns true if a move started, was queued behind the one in progress, or a draw began.
   */
  function attack(move) {
    if (!player.grounded || player.windup > 0) return false;
    if (rangedHeld()) return startDraw(draw);
    const id = pressAttack(combo, chain());
    if (id) begin(id, move);
    return true;
  }

  /**
   * The attack button let go: what was drawn is loosed, with the charge it had (a tap: the least).
   * Returns the charge (0..1), or -1 if nothing was drawn.
   */
  function release(move) {
    const charge = releaseDraw(draw);
    if (charge < 0) return -1;
    if (!rangedHeld() || !player.grounded) return -1;
    loosed = charge;
    const id = pressAttack(combo, chain());
    if (id) begin(id, move);
    return charge;
  }

  /** Something was struck at `point`, the blow going along (dx, dz). Returns what it did. */
  function land(t, dx, dz, power, at) {
    let what = 'stagger';
    if (t.kind === 'person') {
      hitPerson(t, dx, dz, power, at, player);
    } else if (t.kind === 'loose') {
      // The body is the physics world's: add to its velocity (which wakes it).
      const { body } = t.prop;
      looseKick(t.mass, power, dx, dz, kick);
      knocks.bodies.kick(body, kick[0], kick[1], kick[2]);
      what = 'knock';
    } else {
      what = targets.hit(t, dx, dz, power, at);
    }
    fx.burst(t.look || t.kind, at, dx, dz, power, what === 'break');
    stats.hits++;
    stats.last = what;
    return what;
  }

  function strike(id) {
    const move = MOVES[id];
    stats.blows++;
    if (move.ranged) {
      // Aimed: at the point the crosshair is on as the pellet leaves. Not aimed: the quick shot that aims itself.
      if (sight) weapons.fireAt(castSight().point, sight.direction, loosed);
      else weapons.fire(player.yaw, list, loosed);
      stats.aimed = sight ? aimed.kind : null;
      stats.charge = loosed;
      return;
    }
    const n = meleeHits(player.x, player.y, player.z, player.yaw, move, list, reached);
    if (n === 0) return;
    impactOf(move, impact);
    const limbY = player.hero.joints[move.limb].transform.getWorldPosition()[1];
    for (let k = 0; k < n; k++) {
      const t = list[reached[k]];
      knockDirection(player.x, player.z, player.yaw, t.x, t.z, dir);
      // Where it landed: on the near side of the thing, at the height of the fist, the foot or the weapon.
      point[0] = t.x - dir.x * t.r * 0.7;
      point[1] = Math.max(t.y + 0.25, Math.min(t.y + 1.3, limbY));
      point[2] = t.z - dir.z * t.r * 0.7;
      land(t, dir.x, dir.z, impact.power, point);
    }
    addHitStop(stop, impact.stop);
    addTrauma(shake, impact.trauma);
  }

  /** A pellet came down: on `list[index]`, or (-1) on a wall or the ground. */
  function pelletLanded(index, at, velocity, power) {
    const speed = Math.hypot(velocity[0], velocity[2]) || 1;
    const dx = velocity[0] / speed;
    const dz = velocity[2] / speed;
    if (index < 0) {
      fx.burst('stone', at, -dx, -dz, 0.2);
      return;
    }
    land(list[index], dx, dz, power, at);
    addTrauma(shake, 0.08 + 0.05 * power);
    stats.pelletHits++;
  }

  /** What is in hand changed: whatever blow was under way is dropped, and the chain starts over. */
  function rearm(did) {
    if (!did) return did;
    cancelDraw(draw);
    cancelCombo(combo);
    endPlayerStrike(player);
    return did;
  }

  /** A cone in the way of someone walking, the hero or anyone else, is knocked over, not walked through. */
  function nudgeCones() {
    for (const who of knocks.people) {
      if (who.down || !who.active || who.speed < 1.2) continue;
      const b = who.body;
      for (const t of targets.list) {
        if (t.kind !== 'cone' || !t.body.settled || Math.abs(t.y - b.y) > 0.5) continue;
        const dx = t.x - b.x;
        const dz = t.z - b.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.42 || d < 1e-4) continue;
        targets.hit(t, dx / d, dz / d, Math.min(1, who.speed * 0.12), null);
      }
    }
  }

  return {
    targets,
    people,
    loose,
    weapons,
    list,
    combo,
    stats,
    fx,
    /** Circles a walker cannot pass: dummies and targets. (Crates are loose things: src/knocks.js.) */
    blockers: targets.blockers,
    attack,
    release,
    /** Let the sling down without loosing (the window lost the keys). */
    cancelDraw: () => cancelDraw(draw),
    /** The sling being drawn: { on, charge 0..1 }, read every frame for the mark by the crosshair. */
    get draw() {
      return draw;
    },
    get charge() {
      return drawCharge(draw);
    },
    /** While aiming: something stands between the hand and what the crosshair is on. */
    get blocked() {
      return sight !== null && blocked;
    },
    /** E on a weapon lying in reach: returns its id, or null. */
    take: () => rearm(weapons.take()),
    /** Keys 1, 2, 3 (`n` 0, 1, 2): the fists, or a carried weapon. */
    select: (n) => rearm(weapons.select(n)),
    /** One button for the same (touch): the next thing carried. */
    cycle: () => rearm(weapons.cycle()),
    /** Q: put down what is in hand. Returns its id, or null with empty hands. */
    drop: () => rearm(weapons.drop()),
    /** True while a blow is being thrown. */
    get busy() {
      return combo.move !== null;
    },
    /**
     * The crosshair's ray while a ranged weapon is aimed ({ origin, direction: unit }, kept by reference
     * and read every frame), or null when it is not: then a shot is the quick one that aims itself.
     */
    setAim(ray) {
      // Letting go of the aim with the sling drawn lets it down: no shot.
      if (sight && !ray) cancelDraw(draw);
      sight = ray;
    },
    /** What the crosshair is on ({ kind, index into `list`, distance, point }), or null when not aiming. */
    get aimed() {
      return sight ? aimed : null;
    },
    /** First thing in a frame: the time the game advances in `dt` real seconds (frames freeze on a hit). */
    frame(dt) {
      realDt = dt;
      return hitStopDt(stop, dt);
    },
    /**
     * Once a frame after the engine has stepped and the player has been posed. `onFoot` is false in or
     * on a vehicle; `move` is the world-space stick, for aiming a chained blow; `lookYaw` the way the
     * camera looks (a shot goes that way); `solids` the circles of parked vehicles, which stop a pellet.
     */
    update(dt, onFoot, move, lookYaw = player.yaw, solids = null) {
      look = lookYaw;
      parked = solids;
      if (combo.move && (!onFoot || !player.grounded)) {
        cancelCombo(combo);
        endPlayerStrike(player);
      }
      if (draw.on && (!onFoot || !rangedHeld())) cancelDraw(draw);
      stepDraw(draw, dt);
      weapons.show(onFoot);
      tickCombo(combo, dt, chain(), events);
      for (const p of people) stepPerson(p, dt);
      for (const t of loose) stepLoose(t);
      if (events.strike) strike(events.strike);
      if (events.started) begin(events.started, move);
      if (events.ended) endPlayerStrike(player);
      // Drive forward into the blow, then stand.
      player.strike.lunge = combo.move && !combo.struck ? MOVES[combo.move].lunge : 0;
      nudgeCones();
      targets.update(dt, player);
      if (sight) castSight();
      // The arm is up along the sight while aiming, and level while a quick shot is drawn; it comes back with the draw.
      const pull = drawCharge(draw);
      weapons.aim(sight ? Math.asin(Math.max(-1, Math.min(1, sight.direction[1]))) : draw.on ? 0 : null, draw.on ? 0.25 + 0.75 * pull : 0);
      weapons.update(dt, list, solids, pelletLanded);
    },
    /** After the follow camera has been placed: knock it about for a moment after a hit. */
    shakeCamera(camEntity) {
      stepShake(shake, realDt, offset);
      if (offset[0] === 0 && offset[1] === 0 && offset[2] === 0) return;
      const p = camEntity.transform.position;
      camEntity.transform.setPosition(p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]);
    },
  };
}
