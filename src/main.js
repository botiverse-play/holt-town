// Holt Town: wiring. World, player, bicycle, cars, helicopter, ambient life, photo mode, input, UI.
import { bootEngine, startLoop } from './boot.js';
import { animateFloaters, buildWorld, fogForAltitude, setupEnvironment } from './world.js';
import {
  createPlayer, placePlayer, playerCanShowMove, playerShowMove, posePlayer, setPlayerVisible,
  stepPlayerAboard, stepPlayerOnFoot, stepPlayerRiding,
} from './player.js';
import { createBike, stepBike, syncBikeVisual } from './bike.js';
import { carBlockers, createCar, driveCar, settleParkedCar, syncCarVisual } from './car.js';
import { HELI_GROUND_RADIUS, createHeli, flyHeli, heliStatus, settleParkedHeli, shutDownHeli, syncHeliVisual } from './heli.js';
import { createAmbient } from './ambient.js';
import { createPhotoMode } from './photo-mode.js';
import { createInput } from './input.js';
import { createUi } from './ui.js';
import { createMinimap } from './minimap.js';
import { createCollisionWorld } from './logic/collision.js';
import { parkCar } from './logic/drive.js';
import { flightInput, stickToWorld } from './logic/input.js';
import {
  availableTarget, createMountState, currentThing, dismountSpot, exitSpot, leaveBlock, pressMount, tickMount,
} from './logic/mount.js';
import { CAMERA_RIGS, createFollowCamera, orbitCamera, updateFollowCamera } from './logic/camera.js';
import { CARS, WORLD, deckAt, groundHeight } from './logic/layout.js';

const DEG = Math.PI / 180;

/** How quickly the camera swings back behind each thing (see updateFollowCamera). */
const FOLLOW_RATE = { foot: 0.7, bike: 2.2, car: 2.4, heli: 1.8 };
/** Where the player may be put down beside each kind of thing: distances to try, nearest first (m). */
const EXIT_DISTANCES = { bike: [0.9, 1.5], car: [1.75, 2.4, 3.2], heli: [3.2, 4.5, 6, 7.5, 9, 11] };
/** Standing next to the rooftop pad counts as "at the helicopter". */
const PAD_RANGE = 9.2;

const HINTS = {
  enter: {
    bike: ['W 蹬车 · S 刹车 · A/D 转向', '摇杆骑行 · 停稳后点「下车」'],
    car: ['W 油门 · S 刹车，停住后倒车 · A/D 转向 · 空格 手刹 · 停稳后按 E 下车', '摇杆：前进 · 后拉刹车，停住后倒车 · 左右转向 ·「手刹」甩尾'],
    heli: ['Space 升 · Shift 降 · W/S 前倾/后仰 · A/D 转向 · Z/C 侧飞 · 落地停稳后按 E 离机', '「升」「降」管高度 · 摇杆倾斜和转向 · 落稳后离机'],
  },
  blocked: {
    fast: { bike: '先停稳再下车', car: '先停稳再下车', heli: '等停稳再离机' },
    airborne: { heli: '先降落再离机' },
    'no-landing': { heli: '这里不能降落，换一块平地' },
  },
  nothingNear: '走到黄色箭头下再按',
  noRoom: '这里没有落脚的地方，挪一挪',
};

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
  const cars = CARS.map((spec) => createCar(scene, spec));
  const heli = createHeli(scene, world.operables.heli, collision);
  const ambient = createAmbient(scene, world);
  const photo = createPhotoMode(scene, engine.backend);
  const mount = createMountState();
  const cam = createFollowCamera(player.yaw);
  const minimap = createMinimap(document.getElementById('stage'));
  let time = 0;
  let airView = 0;

  /** Snapshots of everything operable, for the mount state machine. */
  function things() {
    const h = heliStatus(heli);
    return [
      { id: bike.id, kind: 'bike', x: bike.state.x, z: bike.state.z, yaw: bike.state.yawRad, speed: bike.state.forwardSpeed },
      ...cars.map((c) => ({ id: c.id, kind: 'car', x: c.state.x, z: c.state.z, yaw: c.state.yawRad, speed: c.state.forwardSpeed })),
      {
        id: heli.id, kind: 'heli', x: heli.state.x, z: heli.state.z, yaw: heli.state.yawRad,
        speed: h.speed, grounded: h.grounded, landable: h.landable, range: h.onDeck ? PAD_RANGE : undefined,
      },
    ];
  }

  /** Circles of the vehicles standing about, except the one being operated. */
  function parkedBlockers() {
    const out = [];
    for (const c of cars) if (c.id !== mount.id) out.push(...carBlockers(c));
    if (mount.id !== heli.id && heli.surface.kind !== 'deck') out.push({ x: heli.state.x, z: heli.state.z, r: HELI_GROUND_RADIUS });
    return out;
  }

  function canStand(x, z) {
    if (Math.abs(x) > WORLD.half || z < -WORLD.half) return false;
    if (z > WORLD.quayZ - 0.4 && !deckAt(x, z)) return false; // the water, unless it is a pier
    if (collision.blocked(x, z, 0.4)) return false;
    for (const c of cars) for (const b of carBlockers(c)) if (Math.hypot(x - b.x, z - b.z) < b.r + 0.38) return false;
    return Math.hypot(x - heli.state.x, z - heli.state.z) > HELI_GROUND_RADIUS + 0.38 || heli.surface.kind === 'deck';
  }

  function toggleMount() {
    const list = things();
    const hint = ui.touch() ? 1 : 0;
    const target = availableTarget(mount, player, list);
    if (!target) {
      if (mount.cooldown > 0) return;
      const now = currentThing(mount, list);
      const why = now && leaveBlock(now);
      if (!now) ui.say(HINTS.nothingNear);
      else if (why) ui.say(HINTS.blocked[why][now.kind]);
      return;
    }
    const { thing } = target;
    if (target.action === 'mount') {
      pressMount(mount, player, list);
      if (thing.kind !== 'bike') setPlayerVisible(player, false);
      ui.setFlying(thing.kind === 'heli');
      ui.setDriving(thing.kind === 'car');
      ui.say(HINTS.enter[thing.kind][hint], thing.kind === 'heli' ? 9 : 5);
      return;
    }
    // Stepping out: find somewhere to stand first.
    let spot = exitSpot(thing, canStand, EXIT_DISTANCES[thing.kind]);
    // A bicycle can always be stepped off; walking sorts out a tight spot.
    if (!spot && thing.kind === 'bike') spot = dismountSpot(thing);
    if (!spot) {
      ui.say(HINTS.noRoom);
      return;
    }
    pressMount(mount, player, list);
    if (thing.kind === 'bike') {
      parkCar(bike.state); // same sim state shape
    } else if (thing.kind === 'car') {
      parkCar(cars.find((c) => c.id === thing.id).state);
      ui.setDriving(false);
    } else {
      shutDownHeli(heli);
      ui.setFlying(false);
    }
    placePlayer(player, spot.x, spot.z, thing.yaw);
    setPlayerVisible(player, true);
  }

  function showMove() {
    if (mount.mode !== 'foot') ui.say(mount.mode === 'heli' ? '先离机再耍' : '先下车再耍');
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
    liftUpEl: document.getElementById('btn-up'),
    liftDownEl: document.getElementById('btn-down'),
    handbrakeEl: document.getElementById('btn-handbrake'),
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

  /** One frame. `draw: false` advances the game without rendering (used by the scripted boot check). */
  function step(dt, draw = true) {
    time += dt;
    tickMount(mount, dt);
    const stick = input.stick();
    const turn = input.cameraTurn();
    if (turn) {
      cam.yaw -= turn * dt * 1.9;
      cam.idle = 0;
    }

    const mode = mount.mode;
    const riding = mode === 'bike';
    const aboard = mode === 'car' || mode === 'heli';
    const car = mode === 'car' ? cars.find((c) => c.id === mount.id) : null;
    const solids = [...ambient.blockers, ...parkedBlockers()];
    const vehicles = ambient.blockers.filter((b) => b.r > 0.5);

    if (riding) {
      stepBike(bike, dt, stick, collision, solids);
      stepPlayerRiding(player, bike);
    } else if (car) {
      driveCar(car, dt, stick, collision, solids, input.handbrake());
      stepPlayerAboard(player, car.state, Math.abs(car.state.forwardSpeed));
    } else if (mode === 'heli') {
      const extras = input.flight();
      // Things it must not settle onto: parked cars and moving traffic, as low obstacles.
      const obstacles = solids.filter((b) => b.r > 0.5).map((b) => ({ kind: 'circle', x: b.x, z: b.z, r: b.r, top: 2.2 }));
      flyHeli(heli, dt, flightInput(stick, extras.keys, extras.lift), obstacles);
      // Airborne it always counts as moving, so the camera swings behind it even in a hover turn.
      stepPlayerAboard(player, heli.state, heli.state.isGrounded ? 0 : Math.max(1, heliStatus(heli).speed));
    } else {
      stepPlayerOnFoot(player, dt, stickToWorld(stick, cam.yaw), collision, solids);
    }
    for (const c of cars) {
      if (c !== car && vehicles.some((b) => Math.hypot(b.x - c.state.x, b.z - c.state.z) < b.r + 3.2)) settleParkedCar(c, collision, vehicles);
      syncCarVisual(c, dt, c === car);
    }
    if (mode !== 'heli') settleParkedHeli(heli, vehicles);
    syncBikeVisual(bike, dt, riding);
    syncHeliVisual(heli, dt, mode === 'heli');

    const target = availableTarget(mount, player, things());
    // In a vehicle the button always reads as the way out, greyed while that is not possible.
    if (mode !== 'foot') ui.setMount('dismount', mode, Boolean(target));
    else ui.setMount(target ? 'mount' : null, target ? target.thing.kind : undefined);
    ui.setFlourish(playerCanShowMove(player, mode !== 'foot'));
    ui.setSpeed(mode === 'foot' ? null : (mode === 'heli' ? heliStatus(heli).speed : player.speed) * 3.6);

    animateFloaters(world.floaters, time);
    engine.update(dt); // steps the engine sims (traffic, crowd, flock, blinking faces)
    ambient.update(dt);
    posePlayer(player, dt, riding ? bike : null, aboard); // after the engine: a playing clip has been sampled by now

    const view = updateFollowCamera(cam, dt, player, FOLLOW_RATE[mode], groundHeight, CAMERA_RIGS[mode]);
    camEntity.transform.setPosition(view.position[0], view.position[1], view.position[2]);
    camera.lookAtTarget = view.target;
    // Shadows stay centred on the ground under an aircraft, and the haze opens up with height.
    const groundY = mode === 'heli' ? heli.surface.floor : player.y;
    scene.shadows = { ...scene.shadows, focusTarget: [player.x, groundY, player.z] };
    const air = mode === 'heli' ? Math.max(0, Math.min(1, heli.height / 35)) : 0;
    const eased = Math.abs(air - airView) < 0.004 ? air : airView + (air - airView) * Math.min(1, dt * 1.5);
    if (eased !== airView) {
      airView = eased;
      scene.fog = fogForAltitude(airView);
    }

    minimap.update(dt, player, things(), mount.id);
    if (draw) present();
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
    step,
    cam,
    player,
    bike,
    cars,
    heli,
    mount,
    placePlayer: (x, z) => placePlayer(player, x, z, player.yaw),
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
