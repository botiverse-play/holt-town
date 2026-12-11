// The one place loose bodies are simulated. Everything else in the game talks to this module in
// plain numbers: it hands over boxes, pushers (things that shove but are not shoved: cars, the
// player) and jointed figures, calls `step`, and reads positions, rotations, velocities and
// contacts back. What does the simulating is the engine's PhysicsWorld3D: the boxes are free rigid
// bodies that tumble, stack, come to rest and fall asleep there. Swapping the solver means
// rewriting this file only.
import { PhysicsWorld3D, createHumanoidRagdoll3D } from '@holtjs/stage/physics3d';

const MAX_CONTACTS = 16;

/**
 * `groundAt(x, z)` is the terrain; `collision` the town's static 2D colliders (src/logic/collision.js),
 * which stand in the simulation as walls.
 */
export function createBodies({ groundAt, collision }) {
  const world = new PhysicsWorld3D({ gravity: [0, -9.81, 0], minCollisionEventSpeed: 1.5 });
  world.addCollider({
    shape: { kind: 'heightfield', minX: -400, maxX: 400, minZ: -400, maxZ: 400, sampleHeight: groundAt },
    friction: 0.9,
    restitution: 0.1,
  });
  for (const col of collision.colliders) {
    const floor = groundAt(col.x, col.z) - 1;
    const top = Number.isFinite(col.top) ? col.top : floor + 4;
    const hy = Math.max(0.5, (top - floor) / 2);
    if (col.kind === 'circle') {
      world.addCollider({ shape: { kind: 'capsule', radius: col.r, halfHeight: hy }, position: [col.x, floor + hy, col.z], friction: 0.6, restitution: 0.2 });
    } else {
      const yaw = col.yaw || 0;
      world.addCollider({
        shape: { kind: 'box', halfExtents: [col.hx, hy, col.hz] },
        position: [col.x, floor + hy, col.z],
        rotationQuaternion: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
        friction: 0.6,
        restitution: 0.2,
      });
    }
  }

  const boxes = [];
  const pushers = [];
  const figures = [];
  const contacts = [];
  for (let i = 0; i < MAX_CONTACTS; i++) contacts.push({ a: null, b: null, speed: 0, x: 0, y: 0, z: 0 });
  let contactCount = 0;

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

  /**
   * A loose box: half extents (m), mass (kg), centre and heading. It starts asleep where it is put;
   * whatever touches it while moving wakes it, and it goes back to sleep by itself once it rests.
   *
   * The handle: `position` [x, y, z], `rotation` [x, y, z, w], `velocity` [x, y, z], `spin` [x, y, z]
   * (live arrays, read them, do not keep copies), `awake`; `owner` is the caller's to set.
   */
  function addBox({ half, mass, x, y, z, yaw = 0, friction = 0.7, restitution = 0.25 }) {
    const body = world.addRigidBody({
      shape: { kind: 'box', halfExtents: half },
      mass,
      position: [x, y, z],
      rotationQuaternion: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
      friction,
      restitution,
      linearDamping: 0.4, // light, hollow things: the air takes some of it
    });
    body.sleep();
    const box = {
      body,
      half,
      mass,
      position: body.position,
      rotation: body.rotationQuaternion,
      velocity: body.velocity,
      spin: body.angularVelocity,
      get awake() {
        return !body.isSleeping;
      },
      owner: null,
    };
    body.collider.userData = box;
    boxes.push(box);
    return box;
  }

  /** Wake a box. What rests on it wakes when it moves. */
  function wake(box) {
    box.body.wake();
  }

  /** Add to a box's velocity (m/s); it wakes. */
  function kick(box, vx, vy, vz) {
    wake(box);
    box.velocity[0] += vx;
    box.velocity[1] += vy;
    box.velocity[2] += vz;
  }

  /**
   * Push a box along the unit direction (dx, dz): its speed that way is brought up to `speed` (m/s) if
   * it is less. Called every frame by whatever leans on it; the ground's friction is the solver's.
   */
  function drive(box, dx, dz, speed) {
    const v = box.velocity;
    const along = v[0] * dx + v[2] * dz;
    if (along >= speed) return;
    wake(box);
    v[0] += dx * (speed - along);
    v[2] += dz * (speed - along);
    // Whoever pushes it steadies it: standing, it is slid along as it stands, not tripped over its own
    // leading edge by the ground's drag. (One that already lies or leans is left to lie.)
    const q = box.rotation;
    if (1 - 2 * (q[0] * q[0] + q[2] * q[2]) > 0.9) {
      const n = Math.hypot(q[1], q[3]) || 1;
      box.body.setRotationQuaternion(0, q[1] / n, 0, q[3] / n);
      box.spin[0] = 0;
      box.spin[2] = 0;
    }
  }

  /** Take from a box the speed it has along the unit direction (nx, nz), and give `bounce` of it back. */
  function halt(box, nx, nz, bounce = 0) {
    const v = box.velocity;
    const along = v[0] * nx + v[2] * nz;
    if (along <= 0) return 0;
    v[0] -= nx * along * (1 + bounce);
    v[2] -= nz * along * (1 + bounce);
    return along;
  }

  /** Take a box out of the world (it touches nothing and lies still) or put it back in. */
  function setSolid(box, solid) {
    box.body.collider.enabled = solid;
    if (!solid) box.body.sleep();
  }

  /** Set a box turning over: a spin (rad/s) about the horizontal axes, and a hop (m/s). It wakes. */
  function tip(box, wx, wz, hop) {
    wake(box);
    box.spin[0] += wx;
    box.spin[2] += wz;
    box.velocity[1] += hop;
  }

  /** Put a box somewhere, upright, at rest and asleep. */
  function place(box, x, y, z, yaw = 0) {
    box.body.setPosition(x, y, z);
    box.body.setRotationQuaternion(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    box.body.sleep();
  }

  /** Something that pushes and is not pushed: a ball of `radius`. Move it every frame with `movePusher`. */
  function addPusher(radius) {
    const body = world.addRigidBody({ shape: { kind: 'sphere', radius }, kinematic: true, position: [0, -100, 0], friction: 0.5, restitution: 0.5 });
    const pusher = { body, radius, position: body.position, velocity: body.velocity, pusher: true };
    body.collider.userData = pusher;
    pushers.push(pusher);
    return pusher;
  }

  function movePusher(p, x, y, z, vx, vy, vz) {
    p.body.setPosition(x, y, z);
    p.velocity[0] = vx;
    p.velocity[1] = vy;
    p.velocity[2] = vz;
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

  /**
   * Advance everything by `dt`. Returns the number of contacts hard enough to notice this step;
   * read them from `contacts`.
   */
  function step(dt) {
    contactCount = 0;
    world.step(dt);
    return contactCount;
  }

  const tally = { boxes: 0, awake: 0, figures: 0, pushers: 0, walls: 0 };
  /** For the boot check and the tests. */
  function counts() {
    tally.boxes = boxes.length;
    tally.awake = 0;
    for (const box of boxes) if (box.awake) tally.awake++;
    tally.figures = 0;
    for (const f of figures) if (f.active) tally.figures++;
    tally.pushers = pushers.length;
    tally.walls = collision.colliders.length;
    return tally;
  }

  return { addBox, place, wake, kick, drive, halt, setSolid, tip, addPusher, movePusher, addFigure, throwFigure, figureSpeed, poseFigure, stillFigure, step, contacts, counts };
}
