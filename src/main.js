// Holt Town: wiring. World, player, bicycle, cars, helicopter, ambient life, photo mode, input, UI.
import { bootEngine } from './boot.js';
import { animateFloaters, buildWorld, setupEnvironment } from './world.js';
import { createSky } from './sky.js';
import {
  createPlayer, placePlayer, playerCanShowMove, playerPerson, playerShowMove, playerSprinting, posePlayer, setPlayerVisible,
  stepPlayerAboard, stepPlayerOnFoot, stepPlayerRiding,
} from './player.js';
import { createBike, stepBike, syncBikeVisual } from './bike.js';
import { carBlockers, createCar, driveCar, setCarLamps, settleParkedCar, syncCarVisual } from './car.js';
import { HELI_GROUND_RADIUS, createHeli, flyHeli, heliColliders, heliStatus, settleParkedHeli, shutDownHeli, syncHeliVisual } from './heli.js';
import { createAmbient } from './ambient.js';
import { createPhotoMode } from './photo-mode.js';
import { createInput } from './input.js';
import { createUi } from './ui.js';
import { createMinimap } from './minimap.js';
import { createKnocks } from './knocks.js';
import { createWrecks } from './wrecks.js';
import { createCombat } from './combat.js';
import { createCollisionWorld, pushOut } from './logic/collision.js';
import { footSurface, footWalls } from './logic/foot.js';
import { parkCar } from './logic/drive.js';
import { flightInput, stickToWorld } from './logic/input.js';
import {
  availableTarget, createMountState, currentThing, dismountSpot, exitSpot, forceDismount, leaveBlock, pressMount, tickMount,
} from './logic/mount.js';
import { aimEase, aimFov, aimMove, aimView, aimWanted, createAim, mixViews, orbitAim, stepAim } from './logic/aim.js';
import { WEAPONS } from './logic/weapons.js';
import { CAMERA_RIGS, createFollowCamera, orbitCamera, updateFollowCamera } from './logic/camera.js';
import { CARS, WORLD, deckAt, groundHeight, standHeight } from './logic/layout.js';
import {
  WEATHERS, WEATHER_LABELS, createClock, createWeather, formatClock, nextWeather, skipTime, tickClock, tickWeather, weatherParams,
} from './logic/weather.js';
import { EVENT_LABELS, createEvents, eventEffects, tickEvents } from './logic/events.js';
import { createSound } from './sound.js';

const DEG = Math.PI / 180;

/** How quickly the camera swings back behind each thing (see updateFollowCamera). */
const EMPTY = [];
const FOLLOW_RATE = { foot: 0.7, bike: 2.2, car: 2.4, heli: 1.8 };
/** Where the player may be put down beside each kind of thing: distances to try, nearest first (m). */
const EXIT_DISTANCES = { bike: [0.9, 1.5], car: [1.75, 2.4, 3.2], heli: [3.2, 4.5, 6, 7.5, 9, 11] };
/** Standing next to the rooftop pad counts as "at the helicopter". */
const PAD_RANGE = 9.2;

const HINTS = {
  enter: {
    bike: ['W 蹬车 · Shift 猛蹬 · S 刹车 · A/D 转向', '摇杆骑行，推到底猛蹬 · 停稳后点「下车」'],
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

/** Said on picking each weapon up: [keyboard and mouse, touch]. */
const ARMS_HINTS = {
  sword: ['木剑：左键挥砍，连点两段 · 1/2/3 换手 · Q 放下', '木剑：点「打」挥砍 · 点下方的格子换手'],
  bat: ['球棒：左键抡击，扫得宽、打得远 · 1/2/3 换手 · Q 放下', '球棒：点「打」抡击，扫得宽、打得远 · 点下方的格子换手'],
  sling: [
    '弹弓：按住右键瞄准，准星指哪打哪，左键发射 · 不瞄时左键速射，前方有目标会自己瞄 · 1/2/3 换手 · Q 放下',
    '弹弓：按住「瞄」拖动瞄准，准星指哪打哪，点「打」发射 · 不瞄时点「打」速射，前方有目标会自己瞄',
  ],
};

async function main() {
  const ui = createUi();
  const host = document.getElementById('stage');
  const params = new URLSearchParams(location.search);
  const forced = params.get('backend');

  const { engine, scene } = await bootEngine(host, {
    forceBackend: ['webgpu', 'webgl2', 'software'].includes(forced) ? forced : undefined,
  });

  const { camera, camEntity, sun, fill } = setupEnvironment(scene);
  const world = buildWorld(scene);
  const collision = createCollisionWorld(world.colliders);

  const player = await createPlayer(scene, { ...WORLD.spawn, yaw: WORLD.spawn.yaw * DEG });
  const bike = createBike(scene, { ...WORLD.bikeSpawn, yaw: WORLD.bikeSpawn.yaw * DEG });
  const cars = CARS.map((spec) => createCar(scene, spec));
  // The helicopter also meets what nobody on the ground does: roofs, canopies, the beams of gantries.
  const heli = createHeli(scene, world.operables.heli, createCollisionWorld([...world.colliders, ...world.roofs]));
  const wrecks = createWrecks(scene, { cars, heli, collision, groundAt: standHeight });
  // The traffic's cars join `cars`: they are the same kind of car, and everything below treats them so.
  const ambient = createAmbient(scene, world, { cars, collision, wrecks });
  const knocks = createKnocks(scene, { ambient, cars, collision, groundAt: standHeight, wrecks });
  // The hero is one of the people of the town: the same body on foot, knocked down by the same things.
  knocks.setHero(playerPerson(player));
  const photo = createPhotoMode(scene, engine.backend);
  const mount = createMountState();
  const cam = createFollowCamera(player.yaw);
  // Aiming a ranged weapon (src/logic/aim.js): the over-the-shoulder view, and the ray through the crosshair.
  const aim = createAim();
  const walkFov = camera.fovDeg;
  const shoulderView = { position: [0, 0, 0], target: [0, 0, 0] };
  const mixedView = { position: [0, 0, 0], target: [0, 0, 0] };
  const sight = { origin: [0, 0, 0], direction: [0, 0, 1] };
  const aimStick = { x: 0, z: 0 };
  let aimScripted = false; // held by a scripted check (see holdAim below)
  let pelletHits = 0; // how many pellets had struck something when the hit mark was last flashed
  const minimap = createMinimap(document.getElementById('stage'));
  const sky = createSky(scene, world, { sun, fill });
  // The weather and the events are random but seeded: `?seed=7` repeats a run, `?hour=5.5` and `?weather=fog`
  // choose where it starts (for looking at something on purpose, and for checks that need a known sky).
  const seed = params.has('seed') ? Number(params.get('seed')) >>> 0 : (Date.now() ^ (Math.random() * 0x100000000)) >>> 0;
  const startHour = Number(params.get('hour'));
  const clock = createClock(params.has('hour') && Number.isFinite(startHour) ? startHour : 10);
  const weather = createWeather(WEATHERS.includes(params.get('weather')) ? params.get('weather') : 'clear', seed);
  const events = createEvents(seed ^ 0x9e3779b9);
  const sound = createSound();
  const combat = createCombat({ scene, player, collision, ambient, knocks });
  combat.weapons.onChange = (inv) => ui.setArms(inv.slots, inv.held);
  let lampLevel = -1;
  let time = 0;
  let airView = 0;
  let jumpPressed = false;

  /** Snapshots of everything operable, for the mount state machine. */
  function things() {
    const h = heliStatus(heli);
    return [
      { id: bike.id, kind: 'bike', x: bike.state.x, z: bike.state.z, yaw: bike.state.yawRad, speed: bike.state.forwardSpeed },
      ...cars.map((c) => ({ id: c.id, kind: 'car', x: c.state.x, z: c.state.z, yaw: c.state.yawRad, speed: c.state.forwardSpeed, wrecked: c.wrecked })),
      {
        id: heli.id, kind: 'heli', x: heli.state.x, z: heli.state.z, yaw: heli.state.yawRad,
        speed: h.speed, grounded: h.grounded, landable: h.landable, range: h.onDeck ? PAD_RANGE : undefined, wrecked: heli.wrecked,
      },
    ];
  }

  /**
   * Circles of the vehicles standing about, except the one being operated (pass null for all of them).
   * Each carries the height of its roof, so on foot a car can be jumped onto and nothing can be walked through.
   * `shaped`: the helicopter by its real outline (fuselage, nose, cowl, tail boom, fin) and not as one
   * circle - what someone on foot, a pellet and the crosshair's ray meet. Vehicles keep the circle.
   */
  function parkedBlockers(except = mount.id, shaped = false) {
    const out = [];
    for (const c of cars) {
      if (c.id === except) continue;
      for (const b of carBlockers(c)) out.push({ kind: 'circle', x: b.x, z: b.z, r: b.r, top: c.state.y + c.height, car: c });
    }
    if (heli.id !== except) {
      if (shaped) out.push(...heliColliders(heli));
      else out.push({ kind: 'circle', x: heli.state.x, z: heli.state.z, r: HELI_GROUND_RADIUS, top: heli.state.y + heli.topY + 1 });
    }
    return out;
  }

  /** True if someone could stand at (x, z) with their soles at about height `y`: used to step out of things. */
  function canStand(x, z, y) {
    if (Math.abs(x) > WORLD.half || z < -WORLD.half) return false;
    if (z > WORLD.quayZ - 0.4 && !deckAt(x, z)) return false; // the water, unless it is a pier
    const near = [...collision.query(x, z, 0.4), ...parkedBlockers(null, true)];
    return !footWalls(y, near).some((c) => pushOut(x, z, 0.4, c)[2]);
  }

  /** The height someone put down at (x, z) from height `y` stands at. */
  function floorAt(x, z, y) {
    return footSurface(x, z, y, [...collision.query(x, z, 0.4), ...parkedBlockers(null, true)], standHeight(x, z)).floor;
  }

  /** The weapon on the ground the mount key would pick up: one in reach, and nearer than anything to get on or into. */
  function weaponInReach(target) {
    if (mount.mode !== 'foot') return null;
    const pick = combat.weapons.near();
    if (!pick || !target) return pick;
    const { thing } = target;
    return Math.hypot(pick.x - player.x, pick.z - player.z) <= Math.hypot(thing.x - player.x, thing.z - player.z) ? pick : null;
  }

  function toggleMount() {
    if (player.down) return; // knocked off their feet: nothing to do until they are up
    const list = things();
    const hint = ui.touch() ? 1 : 0;
    const target = availableTarget(mount, player, list);
    if (weaponInReach(target)) {
      const id = combat.take();
      if (id) ui.say(ARMS_HINTS[id][hint], 6);
      return;
    }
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
    // Out of a helicopter on its rooftop pad that is the pad itself; otherwise the ground beside the thing.
    const level = thing.kind === 'heli' ? heli.state.y : standHeight(thing.x, thing.z);
    let spot = exitSpot(thing, (x, z) => canStand(x, z, level), EXIT_DISTANCES[thing.kind]);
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
    placePlayer(player, spot.x, spot.z, thing.yaw, floorAt(spot.x, spot.z, level));
    setPlayerVisible(player, true);
  }

  /** The vehicle was wrecked under the player: out they go, wherever there is room, without being asked. */
  function putOut(vehicle) {
    const thing = things().find((t) => t.id === vehicle.id);
    const level = thing.kind === 'heli' ? heli.state.y : standHeight(thing.x, thing.z);
    const spot =
      exitSpot(thing, (x, z) => canStand(x, z, level), EXIT_DISTANCES[thing.kind]) ||
      exitSpot(thing, (x, z) => canStand(x, z, standHeight(x, z)), [14, 20, 30, 45, 70, 100]) ||
      WORLD.spawn;
    forceDismount(mount);
    wrecks.ejected(vehicle);
    if (thing.kind === 'car') parkCar(vehicle.state);
    else shutDownHeli(heli);
    ui.setDriving(false);
    ui.setFlying(false);
    placePlayer(player, spot.x, spot.z, thing.yaw, floorAt(spot.x, spot.z, standHeight(spot.x, spot.z)));
    setPlayerVisible(player, true);
  }

  function showMove() {
    if (player.down) return;
    if (mount.mode !== 'foot') ui.say(mount.mode === 'heli' ? '先离机再耍' : '先下车再耍');
    else playerShowMove(player, false);
  }

  function jump() {
    if (mount.mode === 'foot' && !player.down) jumpPressed = true;
  }

  /** The attack button going down: a blow, on foot only, aimed where the stick points; the slingshot begins to draw. */
  function attack() {
    if (mount.mode === 'foot' && !player.down) combat.attack(stickToWorld(input.foot().stick, cam.yaw));
  }

  /** The attack button let go: the slingshot looses what was drawn. */
  function attackEnd() {
    if (mount.mode === 'foot') combat.release(stickToWorld(input.foot().stick, cam.yaw));
  }

  /** Keys 1, 2, 3 (`n` 0, 1, 2), or `n` < 0 for "the next one" (the touch button). */
  function selectWeapon(n) {
    if (mount.mode !== 'foot') return;
    if (n < 0) combat.cycle();
    else combat.select(n);
  }

  /** Q with a weapon in hand puts it down (and answers true: the key is not a camera turn then). */
  function dropWeapon() {
    return mount.mode === 'foot' && Boolean(combat.drop());
  }

  function changeWeather() {
    ui.say(`天气：${WEATHER_LABELS[nextWeather(weather)]}`);
  }

  function fastForward() {
    skipTime(clock);
    ui.say('时间快进三小时');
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
      if (action === 'jump') jump();
      if (action === 'attack') attack();
      if (action === 'slot1' || action === 'slot2' || action === 'slot3') selectWeapon(Number(action.slice(4)) - 1);
      if (action === 'camLeft') return dropWeapon();
      if (action === 'weather') changeWeather();
      if (action === 'time') fastForward();
    },
    onActionEnd: (action) => (action === 'attack' ? attackEnd() : combat.cancelDraw()),
    aimEl: document.getElementById('btn-aim'),
    onOrbit: (dx, dy) => (aim.on ? orbitAim(cam, aim, dx, dy) : orbitCamera(cam, dx, dy)),
  });
  ui.onMount(toggleMount);
  ui.onPhoto(nextFilter);
  ui.onFlourish(showMove);
  ui.onJump(jump);
  ui.onAttack(attack, attackEnd);
  ui.onSlot(selectWeapon);
  ui.onDrop(dropWeapon);
  // The first time the mouse is captured, say what a click does from now on.
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === host) ui.say('左键出拳，连点连招（也可以按 J）· 地上发光的武器按 E 捡，拿着弹弓按住右键瞄准、按住左键蓄力松开射出 · 道场有木人和靶子，街上有木箱和路锥', 8);
  }, { once: true });
  ui.onWeather(changeWeather);
  ui.onTime(fastForward);

  /** One frame. `draw: false` advances the game without rendering (used by the scripted boot check). */
  function step(dt, draw = true) {
    dt = combat.frame(dt); // a hit freezes the game for a few frames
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
    const drive = input.foot();
    // The aim mode: held, on foot, with a ranged weapon in hand. Anywhere else the button does nothing.
    const inHand = combat.weapons.held;
    const ranged = inHand ? WEAPONS[inHand].ranged : null;
    aim.held = input.aim() || aimScripted;
    stepAim(aim, dt, aimWanted(aim.held, mode, ranged));
    // Every vehicle with the height of its roof, as people on foot and pellets meet them (`standing`, and
    // `parked`, which leaves out the one being operated), and as circles for whatever is driven or ridden.
    const standing = parkedBlockers(null, true);
    const parked = mount.id ? parkedBlockers(mount.id, true) : standing;
    const solids = mount.id ? [...ambient.blockers, ...parkedBlockers()] : EMPTY;
    const vehicles = ambient.vehicles; // the cars the traffic network is moving

    if (riding) {
      stepBike(bike, dt, drive.stick, collision, solids, drive.sprint);
      stepPlayerRiding(player, bike);
    } else if (car) {
      driveCar(car, dt, stick, collision, solids, input.handbrake());
      stepPlayerAboard(player, car.state, Math.abs(car.state.forwardSpeed));
    } else if (mode === 'heli') {
      const extras = input.flight();
      // Things it must not settle onto: cars, parked or in the traffic, as low obstacles.
      const obstacles = solids.filter((b) => b.r > 0.5).map((b) => ({ kind: 'circle', x: b.x, z: b.z, r: b.r, top: 2.2 }));
      flyHeli(heli, dt, flightInput(stick, extras.keys, extras.lift), obstacles);
      // Airborne it always counts as moving, so the camera swings behind it even in a hover turn.
      stepPlayerAboard(player, heli.state, heli.state.isGrounded ? 0 : Math.max(1, heliStatus(heli).speed));
    } else if (!player.down) {
      // What the body walks among: the town, the vehicles (the traffic too, in `parked`), what is fixed in
      // the ground (dummies and targets) and what is loose. The townsfolk are bodies like this one: the two
      // step out of each other's way (src/knocks.js), they are not walls.
      const near = (x, z) => [...collision.query(x, z, 1.4), ...parked, ...combat.blockers, ...knocks.looseNear(x, z)];
      const move = stickToWorld(drive.stick, cam.yaw);
      // Aiming: a slow walk that strafes, the body turned the way the camera looks.
      const walk = aim.on
        ? { move: aimMove(move, aimStick), sprint: false, jump: jumpPressed, face: cam.yaw }
        : { move, sprint: drive.sprint, jump: jumpPressed };
      // What was walked into is pushed along or, at a run, knocked away.
      knocks.walkedInto(player, stepPlayerOnFoot(player, dt, walk, near).touched, dt);
    }
    jumpPressed = false;
    // A car that struck another car: each gets its share of the blow before damage is counted.
    if (car) knocks.shunt(car);
    // Crashes: damage, parts coming off, smoke; a wreck puts its driver out and is replaced after a while.
    const hurt = wrecks.update(dt, player, mount);
    if (hurt.note) ui.say(hurt.note, 4);
    if (hurt.eject) putOut(hurt.eject);
    ui.setCondition(mount.mode === 'foot' ? 0 : hurt.stage);
    for (const c of cars) {
      if (c.lane) continue; // on the traffic network: src/traffic.js moves and draws it
      if (c !== car && !c.shoved && !c.moving && vehicles.some((b) => Math.hypot(b.x - c.state.x, b.z - c.state.z) < b.r + 3.2)) settleParkedCar(c, collision, vehicles);
      syncCarVisual(c, dt, c === car);
    }
    if (mode !== 'heli') settleParkedHeli(heli, vehicles);
    syncBikeVisual(bike, dt, riding);
    syncHeliVisual(heli, dt, mode === 'heli');

    const target = availableTarget(mount, player, things());
    // In a vehicle the button always reads as the way out, greyed while that is not possible.
    if (mode !== 'foot') ui.setMount('dismount', mode, Boolean(target));
    else if (weaponInReach(target)) ui.setMount('mount', combat.weapons.near().id);
    else ui.setMount(target ? 'mount' : null, target ? target.thing.kind : undefined);
    ui.showArms(mode === 'foot');
    ui.setFlourish(playerCanShowMove(player, mode !== 'foot'));
    ui.setSpeed(mode === 'foot' ? null : (mode === 'heli' ? heliStatus(heli).speed : player.speed) * 3.6);
    ui.setJump(mode === 'foot');
    ui.setAttack(mode === 'foot');
    ui.setAimButton(mode === 'foot' && Boolean(ranged));

    animateFloaters(world.floaters, time);
    engine.update(dt); // steps the engine sims (traffic, crowd, flock, blinking faces)
    ambient.update(dt, { player, mode, mountId: mount.id, bike, heli, eye: camEntity.transform.position });
    // Shoved cars slide, struck pedestrians fly and get up, loose props are knocked about.
    knocks.update(dt, player, car, mode === 'foot' || mode === 'bike', mode === 'bike', [...standing, ...combat.blockers]);
    posePlayer(player, dt, riding ? bike : null, aboard); // after the engine: a playing clip has been sampled by now
    combat.update(dt, mode === 'foot', stickToWorld(drive.stick, cam.yaw), cam.yaw, parked);

    const rig = mode === 'foot' && playerSprinting(player) ? CAMERA_RIGS.sprint : CAMERA_RIGS[mode];
    if (aim.on) cam.idle = 0; // the view is the player's while they aim: it does not drift behind the heading
    let view = updateFollowCamera(cam, dt, player, FOLLOW_RATE[mode], groundHeight, rig);
    // Aiming: ease over the right shoulder and narrow the field of view; the screen centre is the line of sight.
    const aiming = aimEase(aim.blend);
    if (aiming > 0) {
      aimView(cam.tx, cam.ty - 1.15, cam.tz, cam.yaw, aim.pitch, groundHeight, shoulderView);
      view = mixViews(view, shoulderView, aiming, mixedView);
    }
    const fov = aimFov(walkFov, aiming);
    if (camera.fovDeg !== fov) camera.fovDeg = fov;
    camEntity.transform.setPosition(view.position[0], view.position[1], view.position[2]);
    camera.lookAtTarget = view.target;
    if (aim.on) {
      // The ray through the crosshair (the engine unprojects the screen centre through the camera as just
      // placed), for the shot (it is read when the pellet leaves) and for the mark's colour.
      const ray = scene.screenToRay3D(engine.width / 2, engine.height / 2, engine.width, engine.height);
      for (let i = 0; i < 3; i++) {
        sight.origin[i] = ray.origin[i];
        sight.direction[i] = ray.direction[i];
      }
    }
    combat.setAim(aim.on ? sight : null);
    ui.setCrosshair(aim.on, aim.on && combat.aimed.kind === 'target' && !combat.blocked, combat.blocked);
    ui.setCharge(combat.draw.on ? combat.charge : -1);
    if (combat.stats.pelletHits !== pelletHits) {
      pelletHits = combat.stats.pelletHits;
      ui.hitMark();
    }
    combat.shakeCamera(camEntity);
    // Shadows stay centred on the ground under an aircraft, and the haze opens up with height.
    const groundY = mode === 'heli' ? heli.surface.floor : player.y;
    scene.shadows = { ...scene.shadows, focusTarget: [player.x, groundY, player.z] };
    const air = mode === 'heli' ? Math.max(0, Math.min(1, heli.height / 35)) : 0;
    airView = Math.abs(air - airView) < 0.004 ? air : airView + (air - airView) * Math.min(1, dt * 1.5);

    // Time of day and weather: the clock runs, the weather turns by itself, and the sky follows both.
    tickClock(clock, dt);
    tickWeather(weather, dt, clock.hour);
    const p = weatherParams(weather);
    // Events on top of the weather: each says a line as it starts; thunder comes a moment after its lightning.
    for (const e of tickEvents(events, dt, clock.hour, p)) {
      if (EVENT_LABELS[e.type]) ui.say(EVENT_LABELS[e.type], 3.5);
      if (e.type === 'thunder') sound.thunder(e.near);
    }
    const fx = eventEffects(events);
    p.wind += fx.wind;
    // The driven car or the bicycle carries a light ahead of itself after dark.
    const lit = car ? car.state : riding ? bike.state : null;
    // (It rides 1.3 m up: an inverse-square light any nearer the road burns a white spot under itself.)
    const beam = lit ? { x: lit.x + Math.sin(lit.yawRad) * 3.2, y: lit.y + 1.3, z: lit.z + Math.cos(lit.yawRad) * 3.2 } : null;
    const look = sky.apply(clock.hour, p, { air: airView, groundY: standHeight(player.x, player.z), beam, view, fx });
    if (Math.abs(look.lamps - lampLevel) > 0.01) {
      lampLevel = look.lamps;
      setCarLamps(lampLevel);
    }
    ui.setSky(formatClock(clock.hour), WEATHER_LABELS[weather.id]);

    minimap.update(dt, player, things(), mount.id);
    if (draw) engine.renderToCanvas();
  }

  step(1 / 60);
  ui.ready();
  // The engine's loop hands out the frames (clamped, paused while the tab is hidden) and presents them.
  // It does not update the engine: `step` does that itself, in the middle, with the hit-stop's dt.
  engine.start((dt) => step(dt, false), { update: false, maxDeltaSec: 0.05 });
  const stopLoop = () => engine.stop();

  // Handle for the boot smoke check.
  console.info(`[holt-town] ready backend=${engine.backend} frames=${engine.time.frameCount}`);
  window.__holtTown = {
    sound,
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
    wrecks,
    knocks,
    ambient,
    collision,
    mount,
    placePlayer: (x, z) => placePlayer(player, x, z, player.yaw),
    toggleMount,
    jump,
    world,
    clock,
    weather,
    events,
    seed,
    changeWeather,
    fastForward,
    nextFilter,
    showMove,
    combat,
    /** Scripted checks: the attack button pressed and let go at once (a tap). */
    attack: () => {
      attack();
      attackEnd();
    },
    /** Scripted checks: hold (true) or let go of (false) the attack button. */
    holdAttack: (on) => (on ? attack() : attackEnd()),
    aim,
    sight,
    camera,
    /** Scripted checks: hold (true) or let go of (false) the aim button. */
    holdAim: (on) => (aimScripted = Boolean(on)),
    /** Scripted checks: move the mouse or drag the view by (dx, dy) CSS pixels. */
    look: (dx, dy) => (aim.on ? orbitAim(cam, aim, dx, dy) : orbitCamera(cam, dx, dy)),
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
