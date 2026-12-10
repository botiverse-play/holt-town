// Fighting on foot: the attack button, the blow landing on whatever stands in its arc, and what a hit
// feels like (a few frozen frames, a knock of the camera, sparks, the struck thing flashing).
// The rules are in src/logic/combat.js; the things to hit in src/targets.js; the sparks in src/hitfx.js.
import { HitReaction3D, MeshRenderer } from '@holtjs/stage/entity';
import { createHitFx } from './hitfx.js';
import { endPlayerStrike, startPlayerStrike } from './player.js';
import { createTargets } from './targets.js';
import {
  CHAINS, MOVES, PROPS, addHitStop, addTrauma, aimYaw, cancelCombo, createCombo, createHitStop, createShake, hitStopDt,
  impactOf, knockDirection, meleeHits, pressAttack, shoveSpeed, stepShake, tickCombo,
} from './logic/combat.js';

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
      chibi, agent, reaction,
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

/**
 * `player` is the body from src/player.js, `collision` the town's static collision world, `ambient` the
 * traffic and pedestrians. See the returned object for what the frame step calls, and when.
 */
export function createCombat({ scene, player, collision, ambient }) {
  const targets = createTargets(scene, collision);
  const people = createPeople(ambient);
  const fx = createHitFx(scene);
  /** Everything a blow can land on. */
  const list = [...targets.list, ...people];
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
  const stats = { blows: 0, hits: 0, last: null };
  let realDt = 0;
  let style = 'fists';

  /** Turn to face the stick if it is pushed, then the nearest thing worth hitting in front, and begin `id`. */
  function begin(id, move) {
    const move0 = MOVES[id];
    const pushed = move && Math.hypot(move.x, move.z) > 0.3;
    const yaw = aimYaw(player.x, player.y, player.z, pushed ? Math.atan2(move.x, move.z) : player.yaw, list);
    startPlayerStrike(player, clipOf[id], move0.from, move0.speed, yaw);
  }

  /**
   * The attack button, on foot. `move` is the world-space stick ({ x, z }), so a blow can be aimed.
   * Returns true if a move started or was queued behind the one in progress.
   */
  function attack(move) {
    if (!player.grounded || player.windup > 0) return false;
    const id = pressAttack(combo, CHAINS[style]);
    if (id) begin(id, move);
    return true;
  }

  function strike(id) {
    const move = MOVES[id];
    stats.blows++;
    const n = meleeHits(player.x, player.y, player.z, player.yaw, move, list, reached);
    if (n === 0) return;
    impactOf(move, impact);
    const limbY = player.hero.joints[move.limb].transform.getWorldPosition()[1];
    for (let k = 0; k < n; k++) {
      const t = list[reached[k]];
      knockDirection(player.x, player.z, player.yaw, t.x, t.z, dir);
      // Where it landed: on the near side of the thing, at the height of the fist or foot.
      point[0] = t.x - dir.x * t.r * 0.7;
      point[1] = Math.max(t.y + 0.25, Math.min(t.y + 1.3, limbY));
      point[2] = t.z - dir.z * t.r * 0.7;
      let what = 'stagger';
      if (t.kind === 'person') hitPerson(t, dir.x, dir.z, impact.power, point, player);
      else what = targets.hit(t, dir.x, dir.z, impact.power, point);
      fx.burst(t.kind, point, dir.x, dir.z, impact.power, what === 'break');
      stats.hits++;
      stats.last = what;
    }
    addHitStop(stop, impact.stop);
    addTrauma(shake, impact.trauma);
  }

  /** A cone in the way of someone walking is knocked over, not walked through. */
  function nudgeCones() {
    if (player.speed < 1.2) return;
    for (const t of targets.list) {
      if (t.kind !== 'cone' || !t.body.settled || Math.abs(t.y - player.y) > 0.5) continue;
      const dx = t.x - player.x;
      const dz = t.z - player.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.42 || d < 1e-4) continue;
      targets.hit(t, dx / d, dz / d, Math.min(1, player.speed * 0.12), null);
    }
  }

  return {
    targets,
    people,
    list,
    combo,
    stats,
    fx,
    /** Circles a walker cannot pass: dummies, targets and whole crates. */
    blockers: targets.blockers,
    attack,
    /** True while a blow is being thrown. */
    get busy() {
      return combo.move !== null;
    },
    /** First thing in a frame: the time the game advances in `dt` real seconds (frames freeze on a hit). */
    frame(dt) {
      realDt = dt;
      return hitStopDt(stop, dt);
    },
    /**
     * Once a frame after the engine has stepped and the player has been posed. `onFoot` is false in or
     * on a vehicle; `move` is the world-space stick, for aiming a chained blow.
     */
    update(dt, onFoot, move) {
      if (combo.move && (!onFoot || !player.grounded)) {
        cancelCombo(combo);
        endPlayerStrike(player);
      }
      tickCombo(combo, dt, CHAINS[style], events);
      for (const p of people) stepPerson(p, dt);
      if (events.strike) strike(events.strike);
      if (events.started) begin(events.started, move);
      if (events.ended) endPlayerStrike(player);
      // Drive forward into the blow, then stand.
      player.strike.lunge = combo.move && !combo.struck ? MOVES[combo.move].lunge : 0;
      if (onFoot) nudgeCones();
      targets.update(dt, player);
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
