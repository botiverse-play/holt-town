// The hero: a skinned glTF character (assets/cozy28_combat_stage.glb, see CREDITS.md).
//
// The asset ships twelve combat clips and no idle, walk or ride clip, so everyday motion is posed here
// every frame without keyframes, from engine parts:
//   - ProceduralGait3D keeps the footholds (a planted foot is latched in world space, a swinging foot
//     follows the engine's swing arc); the cycle phase comes from src/logic/gait.js.
//   - solveTwoBoneIk3D places thigh/shin and upper arm/forearm on those footholds, on the bicycle's
//     pedals and grips, and on the arm-swing targets.
//   - evaluateVitalityWave3D is the breathing waveform.
//   - a jump is posed the same way: the trunk from numbers, the legs and arms by IK (no clip).
//   - Animator plays the combat clips for the "show a move" action.
// The spine, the foot levelling and the cross-fade between sources are the only bone maths written here.
import {
  ProceduralGait3D,
  evaluateVitalityWave3D,
  quatFromEulerXYZ,
  quatMultiply,
  quatSlerp,
  rotateVec3ByQuat3D,
  solveTwoBoneIk3D,
} from '@holtjs/stage/entity';
import { loadGltfIntoScene, normalizeCharacterEntity3D } from '@holtjs/stage/gltf';
import { BIKE_FIT } from './logic/bikefit.js';
import { GAIT, advanceStride, createStride, hipCeiling, hipDropFor, strideFor } from './logic/gait.js';
import { airPose, crouchDrop, ridingPose, standingPose } from './logic/pose.js';

export const HERO_ASSET = 'assets/cozy28_combat_stage.glb';
export const HERO_HEIGHT = 1.4;

const JOINT_NAMES = [
  'Root', 'Hips', 'Spine', 'Chest', 'Neck', 'Head',
  'UpperArm_L', 'Forearm_L', 'Hand_L', 'UpperArm_R', 'Forearm_R', 'Hand_R',
  'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R',
];
// Index 0 is the character's left (+X in body space), matching the gait's leg order.
const LEGS = [
  ['Thigh_L', 'Shin_L', 'Foot_L'],
  ['Thigh_R', 'Shin_R', 'Foot_R'],
];
const ARMS = [
  ['UpperArm_L', 'Forearm_L', 'Hand_L'],
  ['UpperArm_R', 'Forearm_R', 'Hand_R'],
];
const SIDE = [1, -1];
// A forearm's local +X is the elbow's hinge axis in this rig: a positive turn brings the hand forward.
const ELBOW_FLEX = [Math.sin(0.25), 0, 0, Math.cos(0.25)];

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerp = (a, b, t) => a + (b - a) * t;

function collectJoints(root) {
  const found = {};
  const walk = (e) => {
    if (JOINT_NAMES.includes(e.name) && !found[e.name]) found[e.name] = e;
    for (const c of e.children) walk(c);
  };
  walk(root);
  for (const name of JOINT_NAMES) if (!found[name]) throw new Error(`hero rig: joint ${name} missing`);
  return found;
}

/**
 * Load the character into `scene`. `glbBytes` is the asset as a Uint8Array; `groundAt(x, z)` is the
 * height the feet stand on. The hero faces +Z with its feet at the anchor entity's origin.
 */
export async function createHero(scene, glbBytes, { groundAt = () => 0 } = {}) {
  const anchor = scene.createRootEntity('Hero');
  const loaded = await loadGltfIntoScene(scene, glbBytes, { autoPlayAnimation: false, rootName: 'HeroModel' });
  // The model is authored at toy size; size it against the town while it is still in its bind pose.
  normalizeCharacterEntity3D(loaded.root, { targetHeight: HERO_HEIGHT, centerXZ: false });
  const modelPos = [...loaded.root.transform.position];
  anchor.addChild(loaded.root);
  loaded.root.transform.setPosition(modelPos[0], modelPos[1], modelPos[2]);
  for (const r of loaded.skinnedRenderers) {
    r.castShadow = true;
    r.receiveShadow = true;
  }

  const joints = collectJoints(loaded.root);
  const order = JOINT_NAMES.map((name) => joints[name]);
  const bind = order.map((j) => ({
    p: [...j.transform.position],
    q: [...j.transform.rotationQuaternion],
    s: [...j.transform.scale],
  }));

  // Measure the skeleton once, in body space (the anchor is still at the origin, unrotated).
  const at = (name) => joints[name].transform.getWorldPosition();
  const metrics = {
    scale: loaded.root.transform.scale[0],
    hipX: Math.abs(at('Thigh_L')[0]),
    thigh: dist(at('Thigh_L'), at('Shin_L')),
    shin: dist(at('Shin_L'), at('Foot_L')),
    ankleHeight: at('Foot_L')[1],
    arm: dist(at('UpperArm_L'), at('Forearm_L')) + dist(at('Forearm_L'), at('Hand_L')),
  };
  metrics.legLength = metrics.thigh + metrics.shin;
  metrics.hipHeight = at('Thigh_L')[1];
  const footBindRot = LEGS.map(([, , foot]) => [...joints[foot].transform.getWorldRotationQuaternion()]);

  // The gait lives on its own frame so it can be stepped several times per rendered frame (see stepFeet).
  const gaitFrame = scene.createRootEntity('HeroGaitFrame');
  const gait = gaitFrame.addComponent(ProceduralGait3D).configure({
    pattern: 'biped',
    dutyFactor: GAIT.duty,
    groundSampler: groundAt,
    legs: SIDE.map((side) => ({ homeOffsetLocal: [side * metrics.hipX, 0, 0] })),
  });
  // Stepped by hand with an explicit phase, not by the engine's own late update.
  gait.enabled = false;

  const clips = loaded.animator ? loaded.animator.clips.map((c) => ({ name: c.name, duration: c.duration })) : [];
  // The one-clip "reel" comes last so the single moves are seen first.
  clips.sort((a, b) => Number(a.name.includes('_00_')) - Number(b.name.includes('_00_')));

  return {
    anchor,
    model: loaded.root,
    animator: loaded.animator,
    renderers: loaded.skinnedRenderers,
    joints,
    order,
    bind,
    metrics,
    footBindRot,
    gait,
    gaitFrame,
    stride: createStride(),
    clips,
    // Set while something is held in the right hand: that arm's pose on foot and in the air
    // ({ dir, straight }, as in standingPose) in place of the swinging one. See src/weapons.js.
    carry: null,
    mode: 'none',
    time: 0,
    walk: 0,
    effort: 0,
    sprint: 0,
    drop: 0.012,
    blend: null,
    last: [0, 0],
    ik: { foot: [0, 0], hand: [0, 0] },
  };
}

// --- small helpers ------------------------------------------------------------------------------

function restoreBind(hero) {
  for (let i = 0; i < hero.order.length; i++) {
    const t = hero.order[i].transform;
    const b = hero.bind[i];
    t.setPosition(b.p[0], b.p[1], b.p[2]);
    t.setRotationQuaternion(b.q[0], b.q[1], b.q[2], b.q[3]);
    t.setScale(b.s[0], b.s[1], b.s[2]);
  }
}

/** Remember the current joint pose and cross-fade from it over `seconds`. */
function beginBlend(hero, seconds) {
  hero.blend = {
    t: 0,
    seconds,
    from: hero.order.map((j) => ({ p: [...j.transform.position], q: [...j.transform.rotationQuaternion] })),
  };
}

const scratchQ = [0, 0, 0, 1];
function applyBlend(hero, dt) {
  const b = hero.blend;
  if (!b) return;
  b.t += dt;
  const u = Math.min(1, b.t / b.seconds);
  if (u >= 1) {
    hero.blend = null;
    return;
  }
  const k = u * u * (3 - 2 * u);
  for (let i = 0; i < hero.order.length; i++) {
    const t = hero.order[i].transform;
    const f = b.from[i];
    const p = t.position;
    t.setPosition(lerp(f.p[0], p[0], k), lerp(f.p[1], p[1], k), lerp(f.p[2], p[2], k));
    quatSlerp(scratchQ, f.q, t.rotationQuaternion, k);
    t.setRotationQuaternion(scratchQ[0], scratchQ[1], scratchQ[2], scratchQ[3]);
  }
}

/** Body-space direction -> world. */
function toWorldDir(hero, v) {
  return rotateVec3ByQuat3D(v, hero.anchor.transform.rotationQuaternion);
}

/** World point -> body space. */
function toBody(hero, p) {
  const q = hero.anchor.transform.rotationQuaternion;
  const o = hero.anchor.transform.position;
  return rotateVec3ByQuat3D([p[0] - o[0], p[1] - o[1], p[2] - o[2]], [-q[0], -q[1], -q[2], q[3]]);
}

const eulerQ = [0, 0, 0, 1];
const outQ = [0, 0, 0, 1];
/** Turn joint `name` by pitch/yaw/roll (about its parent's axes) on top of its bind rotation. */
function turnJoint(hero, name, r) {
  const i = JOINT_NAMES.indexOf(name);
  quatFromEulerXYZ(eulerQ, r.pitch, r.yaw, r.roll);
  quatMultiply(outQ, eulerQ, hero.bind[i].q);
  hero.order[i].transform.setRotationQuaternion(outQ[0], outQ[1], outQ[2], outQ[3]);
}

/** Put the hip joints at body-space height `hipY`, shifted by (dx, dz), and pose the spine. */
function poseTrunk(hero, pose, hipY) {
  const m = hero.metrics;
  const i = JOINT_NAMES.indexOf('Hips');
  const b = hero.bind[i].p;
  // Hips sit under an unrotated chain, so a body-space offset is just a rescale into model units.
  hero.order[i].transform.setPosition(
    b[0] + pose.hips.dx / m.scale,
    b[1] + (hipY - m.hipHeight) / m.scale,
    b[2] + pose.hips.dz / m.scale,
  );
  turnJoint(hero, 'Hips', pose.hips);
  turnJoint(hero, 'Spine', pose.spine);
  turnJoint(hero, 'Chest', pose.chest);
  turnJoint(hero, 'Neck', pose.neck);
  turnJoint(hero, 'Head', pose.head);
}

/** IK one leg so its ankle sits `ankleHeight` above `soleWorld`, knee toward `poleBody`, sole level. */
function placeLeg(hero, i, soleWorld, poleBody) {
  const [thighName, shinName, footName] = LEGS[i];
  const { joints, metrics: m } = hero;
  const up = toWorldDir(hero, [0, m.ankleHeight, 0]);
  const target = [soleWorld[0] + up[0], soleWorld[1] + up[1], soleWorld[2] + up[2]];
  const hip = joints[thighName].transform.getWorldPosition();
  const pole = toWorldDir(hero, poleBody);
  const res = solveTwoBoneIk3D(
    joints[thighName],
    joints[shinName],
    joints[footName],
    target,
    [hip[0] + pole[0], hip[1] + pole[1], hip[2] + pole[2]],
    { maxReachFraction: 0.998 },
  );
  hero.ik.foot[i] = dist(res.endEffectorWorldPos, target);
  // Keep the sole parallel to the ground the body stands on, whatever the shin does.
  const foot = joints[footName];
  const parentQ = foot.parent.transform.getWorldRotationQuaternion();
  quatMultiply(outQ, hero.anchor.transform.rotationQuaternion, hero.footBindRot[i]);
  quatMultiply(outQ, [-parentQ[0], -parentQ[1], -parentQ[2], parentQ[3]], outQ);
  foot.transform.setRotationQuaternion(outQ[0], outQ[1], outQ[2], outQ[3]);
}

/** IK one arm so its wrist reaches `targetWorld`, elbow toward `poleBody`. */
function placeArm(hero, i, targetWorld, poleBody) {
  const [upper, fore, hand] = ARMS[i];
  const { joints } = hero;
  // The solver bends a limb in the plane it is already bent in. The bind pose leaves the elbow a hair
  // bent sideways (in the plane of the A-pose), which would make the solver roll the whole upper arm a
  // quarter turn to bring that plane round. Flex the elbow forward first, the way an elbow goes.
  quatMultiply(outQ, hero.bind[JOINT_NAMES.indexOf(fore)].q, ELBOW_FLEX);
  joints[fore].transform.setRotationQuaternion(outQ[0], outQ[1], outQ[2], outQ[3]);
  const shoulder = joints[upper].transform.getWorldPosition();
  const pole = toWorldDir(hero, poleBody);
  const res = solveTwoBoneIk3D(
    joints[upper],
    joints[fore],
    joints[hand],
    targetWorld,
    [shoulder[0] + pole[0], shoulder[1] + pole[1], shoulder[2] + pole[2]],
    { maxReachFraction: 0.998 },
  );
  hero.ik.hand[i] = dist(res.endEffectorWorldPos, targetWorld);
}

function breathAt(time) {
  return evaluateVitalityWave3D({ preset: 'breath', cycle01: time * 0.27 }).value;
}

/** Park both feet under the hips (after a teleport, a dismount or a clip). */
function resetFeet(hero) {
  const a = hero.anchor.transform;
  hero.gaitFrame.transform.setPosition(a.position[0], a.position[1], a.position[2]);
  hero.gaitFrame.transform.setRotationQuaternion(a.rotationQuaternion[0], a.rotationQuaternion[1], a.rotationQuaternion[2], a.rotationQuaternion[3]);
  hero.stride = createStride();
  hero.gait.velocityOverride = [0, 0, 0];
  hero.gait.resetFootholds();
  hero.gait.stepGait(0, hero.stride.phase);
}

/**
 * Step the engine gait along the path covered this frame. The gait latches a foothold on the step in
 * which a foot's phase crosses into stance, so at one step per rendered frame a running foot would land
 * up to a frame of travel (6 cm at top speed) short of where it should; sub-steps keep that under 2 cm.
 */
function stepFeet(hero, dt, inp, fromPhase, toPhase) {
  const { gait, gaitFrame } = hero;
  let span = toPhase - fromPhase;
  if (span < 0) span += 1;
  const n = Math.max(1, Math.min(8, Math.ceil(inp.distance / 0.02)));
  for (let k = 1; k <= n; k++) {
    const back = 1 - k / n;
    gaitFrame.transform.setPosition(inp.x - inp.dx * back, inp.y, inp.z - inp.dz * back);
    gaitFrame.transform.setRotationEuler(0, inp.yaw - inp.turn * back, 0);
    gait.stepGait(dt / n, fromPhase + span * (k / n));
  }
}

// --- pose sources -------------------------------------------------------------------------------

function poseOnFoot(hero, dt, inp) {
  const { gait, stride, metrics: m } = hero;
  const fromPhase = stride.phase;
  const sprint = inp.sprint || 0;
  const step = advanceStride(stride, dt, inp.distance, inp.turn, sprint);
  // Setting off again releases the parked feet into the swing arc: soften that hand-over.
  if (stride.resumed && !hero.blend) beginBlend(hero, 0.12);
  restoreBind(hero);

  const speed = dt > 0 ? inp.distance / dt : 0;
  const sp = strideFor(speed, sprint);
  hero.walk += ((stride.moving ? 1 : 0) - hero.walk) * Math.min(1, dt * 9);
  hero.effort += ((stride.moving ? sp.u : 0) - hero.effort) * Math.min(1, dt * 6);
  hero.sprint += ((stride.moving ? sprint : 0) - hero.sprint) * Math.min(1, dt * 6);
  if (step) {
    gait.strideLength = sp.strideLength;
    gait.stepHeight = sp.stepHeight;
    gait.velocityOverride = dt > 0 ? [inp.dx / dt, 0, inp.dz / dt] : [0, 0, 0];
    stepFeet(hero, dt, inp, fromPhase, stride.phase);
  }
  const soles = gait.legStates.map((leg, i) => (stride.held[i] ? leg.plantedWorldPos : leg.currentFootWorldPos));

  const pose = standingPose(hero.time, stride.phase, hero.walk, hero.effort, breathAt(hero.time), hero.sprint);
  // Bend the knees enough for the stride in use, then never stand taller than a planted foot allows.
  const strideInUse = lerp(lerp(GAIT.strideSlow, GAIT.strideFast, hero.effort), GAIT.strideSprint, hero.sprint);
  const wantDrop = lerp(0.012, hipDropFor(strideInUse, m.legLength), hero.walk);
  hero.drop += (wantDrop - hero.drop) * Math.min(1, dt * 10);
  // Winding up for a jump and absorbing a landing are a deeper knee bend with the trunk folding over it.
  const crouch = inp.crouch || 0;
  pose.spine.pitch += 0.22 * crouch;
  pose.head.pitch -= 0.12 * crouch;
  let hipY = m.hipHeight - hero.drop + pose.hips.dy - crouchDrop(crouch) * m.legLength;
  for (let i = 0; i < 2; i++) {
    const leg = gait.legStates[i];
    if (!stride.held[i] && !leg.inStance) continue;
    const s = toBody(hero, soles[i]);
    const horizontal = Math.hypot(s[0] - (SIDE[i] * m.hipX + pose.hips.dx), s[2] - pose.hips.dz);
    hipY = Math.min(hipY, s[1] + m.ankleHeight + hipCeiling(horizontal, m.legLength * 0.99));
  }
  poseTrunk(hero, pose, hipY);
  for (let i = 0; i < 2; i++) {
    placeLeg(hero, i, soles[i], [SIDE[i] * 0.04, 0.05, 0.6]);
    swingArm(hero, i, i === 0 ? pose.armL : pose.armR);
  }
}

/** IK one arm along a pose's wrist direction (see standingPose). */
function swingArm(hero, i, arm) {
  if (i === 1 && hero.carry) arm = hero.carry;
  const len = Math.hypot(arm.dir[0], arm.dir[1], arm.dir[2]);
  const reach = (hero.metrics.arm * arm.straight) / len;
  const shoulder = hero.joints[ARMS[i][0]].transform.getWorldPosition();
  const d = toWorldDir(hero, [arm.dir[0] * reach, arm.dir[1] * reach, arm.dir[2] * reach]);
  placeArm(hero, i, [shoulder[0] + d[0], shoulder[1] + d[1], shoulder[2] + d[2]], [SIDE[i] * 0.25, -0.2, -1]);
}

/** Off the ground: nothing to plant the feet on, so they hang from the hips where the pose puts them. */
function poseInAir(hero, dt, inp) {
  const m = hero.metrics;
  restoreBind(hero);
  hero.walk += (0 - hero.walk) * Math.min(1, dt * 9);
  const pose = airPose(hero.time, inp.rise || 0, inp.clearance ?? 1);
  poseTrunk(hero, pose, m.hipHeight - 0.012);
  const o = hero.anchor.transform.position;
  for (let i = 0; i < 2; i++) {
    const s = toWorldDir(hero, [SIDE[i] * (m.hipX + pose.feet.spread), pose.feet.lift[i] * m.legLength, pose.feet.fore]);
    placeLeg(hero, i, [o[0] + s[0], o[1] + s[1], o[2] + s[2]], [SIDE[i] * 0.06, 0.05, 0.6]);
    swingArm(hero, i, i === 0 ? pose.armL : pose.armR);
  }
}

function poseRiding(hero, dt, bike) {
  restoreBind(hero);
  const effort = Math.min(1, Math.abs(bike.state.forwardSpeed) / 8);
  hero.effort += (effort - hero.effort) * Math.min(1, dt * 6);
  hero.walk = 0;
  const pose = ridingPose(hero.time, bike.crankAngle, hero.effort, breathAt(hero.time), BIKE_FIT.hip, bike.state.steerAngleRad);
  poseTrunk(hero, pose, pose.hips.dy);
  for (let i = 0; i < 2; i++) {
    placeLeg(hero, i, bike.pedals[i].transform.getWorldPosition(), [SIDE[i] * 0.08, 0.4, 0.6]);
    placeArm(hero, i, bike.grips[i].transform.getWorldPosition(), [SIDE[i] * 0.7, -1, -0.4]);
  }
}

// --- public API ---------------------------------------------------------------------------------

/**
 * Pose the hero for this frame. Call after `engine.update(dt)` (the Animator has then written the clip
 * pose, if one is playing) and before rendering.
 *   inp.mode 'foot': { x, y, z, yaw, distance, dx, dz, turn }  ground pose, and the move (m) and signed yaw change (rad) this frame;
 *                    optional sprint (0..1 sprint blend) and crouch (0..1 jump wind-up / landing)
 *   inp.mode 'air':  { x, y, z, yaw, dx, dz, rise, clearance }  jumping or falling: vertical speed as a fraction of the
 *                    take-off speed, and metres of air under the soles
 *   inp.mode 'bike': { bike }                                  the bicycle from src/bike.js
 *   inp.mode 'clip': { x, y, z, yaw }                          a combat clip started by startHeroClip
 */
export function updateHero(hero, dt, inp) {
  hero.time += dt;
  const t = hero.anchor.transform;
  const changed = inp.mode !== hero.mode;
  if (changed && hero.mode !== 'none' && inp.mode !== 'clip') {
    // Leaving the ground and coming back to it are quick; everything else eases over.
    beginBlend(hero, inp.mode === 'air' ? 0.1 : hero.mode === 'air' ? 0.14 : 0.22);
  }
  hero.mode = inp.mode;

  if (inp.mode === 'bike') {
    const b = inp.bike.root.transform;
    t.setPosition(b.position[0], b.position[1], b.position[2]);
    t.setRotationQuaternion(b.rotationQuaternion[0], b.rotationQuaternion[1], b.rotationQuaternion[2], b.rotationQuaternion[3]);
    poseRiding(hero, dt, inp.bike);
  } else {
    t.setPosition(inp.x, inp.y, inp.z);
    t.setRotationEuler(0, inp.yaw, 0);
    if (inp.mode === 'foot') {
      // A jump the stride was not told about (spawn, dismount, any teleport) would leave the feet behind.
      const jumped = Math.hypot(inp.x - inp.dx - hero.last[0], inp.z - inp.dz - hero.last[1]) > 0.05;
      hero.last = [inp.x, inp.z];
      if (changed || jumped) resetFeet(hero);
      poseOnFoot(hero, dt, inp);
    } else if (inp.mode === 'air') {
      hero.last = [inp.x, inp.z];
      poseInAir(hero, dt, inp);
    }
  }
  applyBlend(hero, dt);
}

/**
 * Start combat clip `index` (an index into `hero.clips`) from wherever the body is now.
 * `at` (clip seconds) and `speed` play a window of it, which is how a single blow is cut out of a long
 * routine; `blend` is how long the body takes to get into it.
 */
export function startHeroClip(hero, index, { at = 0, speed = 1, blend = 0.18 } = {}) {
  const clip = hero.clips[index];
  if (!clip || !hero.animator) return false;
  beginBlend(hero, blend);
  hero.animator.speed = speed;
  hero.animator.play(clip.name, false);
  if (at > 0) hero.animator.sampleAt(at);
  hero.mode = 'clip';
  return true;
}

/**
 * Whatever pose the body is in now (thrown about as a jointed figure, say), ease from it to what
 * `updateHero` poses from here on, over `seconds`.
 */
export function easeHeroFromHere(hero, seconds) {
  beginBlend(hero, seconds);
  hero.mode = 'none';
}

/** Stop the clip; the next `updateHero` in 'foot' or 'bike' mode fades back from it. */
export function stopHeroClip(hero) {
  if (hero.animator) hero.animator.stop();
}
