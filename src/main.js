// Holt Town: wiring. World, player, bicycle, ambient life, photo mode, input, UI.
import { bootEngine, startLoop } from './boot.js';
import { animateFloaters, buildWorld, setupEnvironment } from './world.js';
import { createPlayer, placePlayer, playerCanShowMove, playerShowMove, posePlayer, stepPlayerOnFoot, stepPlayerRiding } from './player.js';
import { createBike, stepBike, syncBikeVisual } from './bike.js';
import { createAmbient } from './ambient.js';
import { createPhotoMode } from './photo-mode.js';
import { createInput } from './input.js';
import { createUi } from './ui.js';
import { createCollisionWorld } from './logic/collision.js';
import { stickToWorld } from './logic/input.js';
import { availableAction, createMountState, dismountSpot, pressMount, tickMount } from './logic/mount.js';
import { createFollowCamera, orbitCamera, updateFollowCamera } from './logic/camera.js';
import { WORLD, groundHeight } from './logic/layout.js';

const DEG = Math.PI / 180;

async function main() {
  const ui = createUi();
  const host = document.getElementById('stage');
  const params = new URLSearchParams(location.search);
  const forced = params.get('backend');

  const { engine, scene, present } = await bootEngine(host, {
    forceBackend: ['webgpu', 'webgl2', 'software'].includes(forced) ? forced : undefined,
  });

  const { camera, camEntity } = setupEnvironment(scene);
  const world = buildWorld(scene);
  const collision = createCollisionWorld(world.colliders);

  const player = await createPlayer(scene, { ...WORLD.spawn, yaw: WORLD.spawn.yaw * DEG });
  const bike = createBike(scene, { ...WORLD.bikeSpawn, yaw: WORLD.bikeSpawn.yaw * DEG });
  const ambient = createAmbient(scene, world);
  const photo = createPhotoMode(scene, engine.backend);
  const mount = createMountState();
  const cam = createFollowCamera(player.yaw);
  let time = 0;

  const bikePos = () => ({ x: bike.state.x, z: bike.state.z, yaw: bike.state.yawRad });

  function toggleMount() {
    const result = pressMount(mount, player, bikePos(), bike.state.forwardSpeed);
    if (result === 'mount') {
      ui.say('W 蹬车 · S 刹车 · A/D 转向');
    } else if (result === 'dismount') {
      bike.state.vx = 0;
      bike.state.vz = 0;
      bike.state.forwardSpeed = 0;
      bike.state.yawRateRadPerSec = 0;
      const spot = dismountSpot(bikePos(), (x, z) => !collision.blocked(x, z, 0.4) && z < WORLD.quayZ);
      placePlayer(player, spot.x, spot.z, bike.state.yawRad);
    } else if (mount.mode === 'bike') {
      ui.say('先停稳再下车');
    } else {
      ui.say('走近自行车再骑');
    }
  }

  function showMove() {
    if (mount.mode === 'bike') ui.say('先下车再耍');
    else playerShowMove(player, false);
  }

  function nextFilter() {
    const label = photo.next();
    ui.say(label ? `滤镜：${label}` : '滤镜：关');
  }

  const input = createInput({
    host,
    stickEl: document.getElementById('stick'),
    knobEl: document.getElementById('knob'),
    onAction: (action) => {
      if (action === 'mount') toggleMount();
      if (action === 'photo') nextFilter();
      if (action === 'flourish') showMove();
    },
    onOrbit: (dx, dy) => orbitCamera(cam, dx, dy),
  });
  ui.onMount(toggleMount);
  ui.onPhoto(nextFilter);
  ui.onFlourish(showMove);

  function step(dt) {
    time += dt;
    tickMount(mount, dt);
    const stick = input.stick();
    const turn = input.cameraTurn();
    if (turn) {
      cam.yaw -= turn * dt * 1.9;
      cam.idle = 0;
    }

    const riding = mount.mode === 'bike';
    if (riding) {
      stepBike(bike, dt, stick, collision, ambient.blockers);
      syncBikeVisual(bike, dt, true);
      stepPlayerRiding(player, bike);
    } else {
      stepPlayerOnFoot(player, dt, stickToWorld(stick, cam.yaw), collision, ambient.blockers);
      syncBikeVisual(bike, dt, false);
    }
    ui.setMount(availableAction(mount, player, bikePos(), bike.state.forwardSpeed));
    ui.setFlourish(playerCanShowMove(player, riding));

    animateFloaters(world.floaters, time);
    engine.update(dt); // steps the engine sims (traffic, crowd, flock, blinking faces)
    ambient.update(dt);
    posePlayer(player, dt, riding ? bike : null); // after the engine: a playing clip has been sampled by now

    const view = updateFollowCamera(cam, dt, player, riding ? 2.2 : 0.7, groundHeight);
    camEntity.transform.setPosition(view.position[0], view.position[1], view.position[2]);
    camera.lookAtTarget = view.target;
    scene.shadows = { ...scene.shadows, focusTarget: [player.x, player.y, player.z] };

    present();
  }

  step(1 / 60);
  ui.ready();
  const stopLoop = startLoop(step);

  // Handle for the boot smoke check.
  console.info(`[holt-town] ready backend=${engine.backend} frames=${engine.time.frameCount}`);
  window.__holtTown = {
    get backend() {
      return engine.backend;
    },
    get fallbackReason() {
      return engine.fallbackReason;
    },
    frames: () => engine.time.frameCount,
    stats: () => engine.lastRenderStats,
    engine,
    stopLoop,
    cam,
    player,
    bike,
    toggleMount,
    nextFilter,
    showMove,
  };
}

main().catch((err) => {
  console.error(err);
  const veil = document.getElementById('veil');
  if (veil) {
    veil.textContent = '启动失败：此浏览器无法运行 3D 渲染';
    veil.classList.add('error');
  }
});
