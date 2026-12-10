// The one place loose bodies are simulated. Everything else in the game talks to this module in
// plain numbers: it hands over boxes, pushers (things that shove but are not shoved: cars, the
// player) and jointed figures, calls `step`, and reads positions, velocities and contacts back.
// What does the simulating is an implementation detail of this file: today the engine's
// PhysicsWorld3D with upright bodies (see the notes at `addBox`), plus the sleeping, waking and
// budgeting that world does not do. Swapping the solver means rewriting this file only.
import { PhysicsWorld3D, createHumanoidRagdoll3D } from '@holtjs/stage/physics3d';
import { SLEEP, slowest, tickSleep } from './logic/impact.js';

const STATIC_REFRESH = 6; // frames between looks at which walls are near a moving body
const WALL_REACH = 3.5;
const PUSHER_REACH = 7; // a pusher takes part only this near a live body
const MAX_CONTACTS = 16;
const MAX_RISE = 4.5; // m/s upward
const MAX_PACE = 18; // m/s over the ground

/**
 * `groundAt(x, z)` is the terrain; `collision` the town's static 2D colliders (src/logic/collision.js),
 * which become walls here as bodies come near them.
 */
export function createBodies({ groundAt, collision }) {
  const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0], substeps: 2, solverIterations: 3, minCollisionEventSpeed: 1.5 });
  world.addCollider({
    shape: { kind: 'heightfield', minX: -400, maxX: 400, minZ: -400, maxZ: 400, sampleHeight: groundAt },
    friction: 0.9,
    restitution: 0.1,
  });

  const boxes = [];
  const pushers = [];
  const figures = [];
  const walls = new Map(); // town collider -> its wall in the simulation, made when first needed
  const wallsOn = [];
  const awake = [];
  const speeds = new Float32Array(256);
  const contacts = [];
  for (let i = 0; i < MAX_CONTACTS; i++) contacts.push({ a: null, b: null, speed: 0, x: 0, y: 0, z: 0 });
  let contactCount = 0;
  let frame = 0;

  world.onCollision((ev) => {
    if (contactCount >= MAX_CONTACTS) return;
    const c = contacts[contactCount++];
    c.a = ev.bodyA.collider.userData || null;
    c.b = ev.bodyB ? ev.bodyB.collider.userData || null : null;
    c.speed = ev.relativeSpeed;
    c.x = ev.worldPoint[0];
    c.y = ev.worldPoint[1];
    c.z = ev.worldPoint[2];
  });

  function wallFor(col) {
    let wall = walls.get(col);
    if (wall) return wall;
    const floor = groundAt(col.x, col.z) - 1;
    const top = Number.isFinite(col.top) ? col.top : floor + 4;
    const hy = Math.max(0.5, (top - floor) / 2);
    if (col.kind === 'circle') {
      wall = world.addCollider({ shape: { kind: 'capsule', radius: col.r, halfHeight: hy }, position: [col.x, floor + hy, col.z], friction: 0.6, restitution: 0.2 });
    } else {
      const yaw = col.yaw || 0;
      wall = world.addCollider({
        shape: { kind: 'box', halfExtents: [col.hx, hy, col.hz] },
        position: [col.x, floor + hy, col.z],
        rotationQuaternion: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
        friction: 0.6,
        restitution: 0.2,
      });
    }
    wall.enabled = false;
    walls.set(col, wall);
    return wall;
  }

  function wallsNear(x, z) {
    for (const col of collision.query(x, z, WALL_REACH)) {
      const wall = wallFor(col);
      if (!wall.enabled) {
        wall.enabled = true;
        wallsOn.push(wall);
      }
    }
  }

  /**
   * A loose box: half extents (m), mass (kg), centre and heading. It starts asleep and outside the
   * simulation; `step` brings it in when the focus is near and wakes it when something reaches it.
   *
   * Bodies here turn about the vertical only. A box free to tumble never comes to rest in this
   * solver (it gains energy at every contact), so the tumbling a knocked-over prop shows is drawn by
   * the caller from the velocity this module reports.
   *
   * The handle: `position` [x, y, z], `rotation` [x, y, z, w], `velocity` [x, y, z] (live arrays,
   * read them, do not keep copies), `awake`, `live`, `radius`; `owner` is the caller's to set.
   */
  function addBox({ half, mass, x, y, z, yaw = 0, friction = 0.7, restitution = 0.45 }) {
    const body = world.addRigidBody({
      shape: { kind: 'box', halfExtents: half },
      mass,
      position: [x, y, z],
      rotationQuaternion: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
      freezeRotationXZ: true,
      linearDamping: 0.5,
      angularDamping: 1.6,
      friction,
      restitution,
    });
    world.removeRigidBody(body);
    const box = {
      body,
      half,
      radius: Math.hypot(half[0], half[1], half[2]),
      position: body.position,
      rotation: body.rotationQuaternion,
      velocity: body.velocity,
      invMass: body.invMass,
      invInertia: [body.invInertiaLocal[0], body.invInertiaLocal[1], body.invInertiaLocal[2]],
      awake: false,
      live: false,
      still: 0,
      owner: null,
    };
    body.collider.userData = box;
    putToSleep(box);
    boxes.push(box);
    return box;
  }

  function putToSleep(box) {
    const b = box.body;
    box.awake = false;
    box.still = 0;
    b.invMass = 0;
    b.invInertiaLocal[0] = b.invInertiaLocal[1] = b.invInertiaLocal[2] = 0;
    b.velocity[0] = b.velocity[1] = b.velocity[2] = 0;
    b.angularVelocity[0] = b.angularVelocity[1] = b.angularVelocity[2] = 0;
  }

  function touching(a, b) {
    const reach = a.radius + b.radius + SLEEP.touch;
    const dx = a.position[0] - b.position[0];
    const dy = a.position[1] - b.position[1];
    const dz = a.position[2] - b.position[2];
    return dx * dx + dy * dy + dz * dz < reach * reach;
  }

  /** Wake a box, and with it whatever rests against it: a stack comes down together. */
  function wake(box) {
    if (box.awake || !box.live) return;
    const b = box.body;
    box.awake = true;
    box.still = 0;
    b.invMass = box.invMass;
    b.invInertiaLocal[0] = box.invInertia[0];
    b.invInertiaLocal[1] = box.invInertia[1];
    b.invInertiaLocal[2] = box.invInertia[2];
    for (const other of boxes) if (!other.awake && other.live && touching(box, other)) wake(other);
  }

  function setLive(box, live) {
    if (box.live === live) return;
    if (!live) putToSleep(box);
    box.live = live;
    if (live) world.addRigidBody(box.body);
    else world.removeRigidBody(box.body);
  }

  /** Add to an awake box's velocity (m/s). */
  function kick(box, vx, vy, vz) {
    if (!box.awake) return;
    box.velocity[0] += vx;
    box.velocity[1] += vy;
    box.velocity[2] += vz;
  }

  /** Put a box somewhere, at rest and asleep. */
  function place(box, x, y, z, yaw = 0) {
    putToSleep(box);
    box.body.setPosition(x, y, z);
    box.body.setRotationQuaternion(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
  }

  /**
   * Something that pushes and is not pushed: a ball of `radius`. Move it every frame with `movePusher`.
   * It only takes part while a live box or a figure is near.
   */
  function addPusher(radius) {
    const body = world.addRigidBody({ shape: { kind: 'sphere', radius }, kinematic: true, position: [0, -100, 0], friction: 0.5, restitution: 0.5 });
    body.collider.enabled = false;
    const pusher = { body, radius, position: body.position, velocity: body.velocity, on: false, moving: false, pusher: true };
    body.collider.userData = pusher;
    pushers.push(pusher);
    return pusher;
  }

  function movePusher(p, x, y, z, vx, vy, vz) {
    p.body.setPosition(x, y, z);
    p.velocity[0] = vx;
    p.velocity[1] = vy;
    p.velocity[2] = vz;
    p.moving = vx * vx + vy * vy + vz * vz > 0.09;
  }

  /**
   * A jointed figure over an entity hierarchy: `bones` = { hips, head, upper_arm_l, upper_arm_r,
   * upper_leg_l, upper_leg_r } (entities under `root`). Dormant until thrown.
   * The handle: `active`, `position` [x, y, z] of the hips (live array).
   */
  function addFigure({ root, bones, mass = 45, limbRadius = 0.15 }) {
    const rag = createHumanoidRagdoll3D({ world, rootEntity: root, boneMap: { root, bones, paths: {} }, totalMass: mass, limbRadius });
    for (const part of rag.parts) {
      part.body.linearDamping = 0.35;
      part.body.angularDamping = 2.2;
      part.body.collider.restitution = 0.05;
      part.body.collider.friction = 0.9;
    }
    const figure = { rag, active: false, position: rag.pelvisBody.position, radius: 0.6 };
    figures.push(figure);
    return figure;
  }

  /** Let a figure go from the pose it is in, with a velocity (m/s) and a spin (rad/s). */
  function throwFigure(figure, velocity, spin) {
    figure.rag.activate({ initialVelocity: velocity, angularVelocity: spin });
    figure.active = true;
  }

  /** Fastest part of a figure (m/s). */
  function figureSpeed(figure) {
    let max = 0;
    for (const part of figure.rag.parts) {
      const v = part.body.velocity;
      const s = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
      if (s > max) max = s;
    }
    return Math.sqrt(max);
  }

  /** Write a figure's pose into its entities. */
  function poseFigure(figure) {
    if (figure.active) figure.rag.syncToSkeleton();
  }

  /** Take a figure out of the simulation; its entities keep the pose they have. */
  function stillFigure(figure) {
    if (!figure.active) return;
    figure.rag.deactivate({ snapRootToPelvisXZ: false, resumeAnimator: false });
    figure.active = false;
  }

  function nearAny(x, y, z, reach) {
    for (const box of boxes) {
      if (!box.live) continue;
      const dx = box.position[0] - x;
      const dz = box.position[2] - z;
      if (dx * dx + dz * dz < reach * reach) return true;
    }
    for (const f of figures) {
      if (!f.active) continue;
      const dx = f.position[0] - x;
      const dz = f.position[2] - z;
      if (dx * dx + dz * dz < reach * reach) return true;
    }
    return false;
  }

  function reaches(mover, radius, box) {
    const reach = radius + box.radius + SLEEP.touch;
    const dx = mover[0] - box.position[0];
    const dy = mover[1] - box.position[1];
    const dz = mover[2] - box.position[2];
    return dx * dx + dy * dy + dz * dz < reach * reach;
  }

  /**
   * Advance everything by `dt`. (focusX, focusZ) is where the player is: boxes farther than
   * SLEEP.liveRadius from it are out of the simulation. Returns the number of contacts hard enough
   * to notice this step; read them from `contacts`.
   */
  function step(dt, focusX, focusZ) {
    frame++;
    contactCount = 0;

    // Who is in: boxes near the player.
    for (const box of boxes) {
      const far = Math.hypot(box.position[0] - focusX, box.position[2] - focusZ);
      // A little slack between leaving and coming back, so a box on the edge does not flicker.
      if (box.live ? far > SLEEP.liveRadius + 4 : far < SLEEP.liveRadius) setLive(box, !box.live);
    }

    // Pushers take part near live bodies, and wake what they reach.
    let anything = false;
    for (const p of pushers) {
      const on = nearAny(p.position[0], p.position[1], p.position[2], PUSHER_REACH + p.radius);
      p.on = on;
      p.body.collider.enabled = on;
      if (on && p.moving) for (const box of boxes) if (box.live && !box.awake && reaches(p.position, p.radius, box)) wake(box);
    }
    for (const f of figures) {
      if (!f.active) continue;
      anything = true;
      for (const box of boxes) if (box.live && !box.awake && reaches(f.position, f.radius, box)) wake(box);
    }

    // Who is awake, and no more of them than the budget.
    awake.length = 0;
    for (const box of boxes) if (box.awake) awake.push(box);
    for (const box of awake) {
      const v = box.velocity;
      if (Math.hypot(v[0], v[1], v[2]) > 1) for (const other of boxes) if (other.live && !other.awake && touching(box, other)) wake(other);
    }
    awake.length = 0;
    for (const box of boxes) if (box.awake) awake.push(box);
    while (awake.length > SLEEP.maxAwake) {
      for (let i = 0; i < awake.length; i++) speeds[i] = Math.hypot(awake[i].velocity[0], awake[i].velocity[1], awake[i].velocity[2]);
      const i = slowest(speeds, awake.length);
      putToSleep(awake[i]);
      awake[i] = awake[awake.length - 1];
      awake.length--;
    }
    if (awake.length > 0) anything = true;
    if (!anything) return 0;

    // Walls near whatever moves.
    if (frame % STATIC_REFRESH === 0 || wallsOn.length === 0) {
      for (const wall of wallsOn) wall.enabled = false;
      wallsOn.length = 0;
      for (const box of awake) wallsNear(box.position[0], box.position[2]);
      for (const f of figures) if (f.active) wallsNear(f.position[0], f.position[2]);
    }

    world.step(dt);

    for (const box of awake) {
      const v = box.velocity;
      // A light box struck from below can leave faster than anything that hit it: keep it believable.
      if (v[1] > MAX_RISE) v[1] = MAX_RISE;
      const pace = Math.hypot(v[0], v[2]);
      if (pace > MAX_PACE) {
        v[0] *= MAX_PACE / pace;
        v[2] *= MAX_PACE / pace;
      }
      const w = box.body.angularVelocity;
      if (tickSleep(box, dt, Math.hypot(v[0], v[1], v[2]), Math.hypot(w[0], w[1], w[2]))) putToSleep(box);
    }
    return contactCount;
  }

  const tally = { boxes: 0, live: 0, awake: 0, figures: 0, pushers: 0, walls: 0 };
  /** For the boot check and the tests. */
  function counts() {
    tally.boxes = boxes.length;
    tally.live = 0;
    tally.awake = 0;
    for (const box of boxes) {
      if (box.live) tally.live++;
      if (box.awake) tally.awake++;
    }
    tally.figures = 0;
    for (const f of figures) if (f.active) tally.figures++;
    tally.pushers = 0;
    for (const p of pushers) if (p.on) tally.pushers++;
    tally.walls = wallsOn.length;
    return tally;
  }

  return { addBox, place, wake, kick, addPusher, movePusher, addFigure, throwFigure, figureSpeed, poseFigure, stillFigure, step, contacts, counts };
}
