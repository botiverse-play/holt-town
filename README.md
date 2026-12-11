# Holt Town · 霍尔特小镇

A small explorable 3D town that runs in the browser. It is the acceptance game for the
[`@holtjs/stage`](https://www.npmjs.com/package/@holtjs/stage) engine: the town itself is generated procedurally
at run time by the engine, and the player is a skinned glTF character driven without walk or idle clips.

> **Non-commercial demo.** The repository bundles one third-party asset, the player character
> `assets/cozy28_combat_stage.glb`, adapted from [`tettat/hajimi-3d-lab`](https://github.com/tettat/hajimi-3d-lab)
> under **CC BY-NC 4.0**. See [`CREDITS.md`](./CREDITS.md) and [`LICENSE`](./LICENSE).

## What is procedural and what is not

| | Source |
|---|---|
| Buildings, props, vehicles, trees, rocks, terrain, water, sky, all their textures | procedural (engine kits and generators, built at run time) |
| Bicycle, cars | procedural (assembled from engine primitives in `src/bike.js` and `src/car.js`) |
| Helicopter | procedural (assembled from engine primitives in `src/heli.js` to the measurements and colours of the engine's service-craft kit, whose one-piece mesh has no parts that turn or come off; flown by the engine's rotorcraft simulation) |
| Ambient pedestrians, including their faces and walk | procedural (`src/character.js`, engine primitives + composed face decals) |
| Traffic, pedestrian and bird movement | procedural (engine simulations) |
| Training dummies, hanging targets, breakable crates, traffic cones | procedural (assembled from engine primitives in `src/targets.js`; the crates are loose bodies like the props of `src/props.js`) |
| Wooden sword, baseball bat, slingshot and its pellets | procedural (engine boxes, cylinders and spheres in `src/weapons.js`) |
| Player character: mesh, skeleton (18 joints), textures | **bundled asset** `assets/cozy28_combat_stage.glb` (CC BY-NC 4.0) |
| Player's twelve combat moves (the `G` action) | **bundled asset**: motion-capture clips inside the same file |
| Player's idle, walk, sprint, jump and bicycle-riding motion | procedural: the asset has no such clips, so `src/hero.js` poses the skeleton every frame with the engine's gait and inverse-kinematics solvers |

There are no other model, image or audio files in the repository.

## What is in it

- A walkable town on painted terrain (roads, pavements, squares, gravel paths), with a harbour, a physical sky,
  sun light and cascaded shadows.
- 17 districts assembled from all 18 of the engine's procedural scene kits: central junction (transit),
  market, urban block, pagoda garden, dojo, conservatory, archive, harbour, railway station, roadside stop,
  forge, old fort (siege), observatory, camp, civic corner, quarry and airship port; service vehicles drive
  the streets.
- A skinned chibi player character with a third-person follow camera. It breathes and shifts its weight when
  standing, strides in step with the ground it actually covers, and can show off twelve combat moves on the spot.
- Sprinting (1.6 times the walk, on longer and quicker strides) and jumping: a crouch, a 1.7 m arc with reduced
  steering in the air, a tuck over the top and a landing crouch. Anything whose top a jump reaches can be landed
  and walked on (the rooftop helipad, the dojo platform, crates, market stalls, parked car roofs); kerbs and the
  piers are simply walked onto; walking off an edge falls; anything taller still blocks.
- A small-wheeled bicycle you can ride: the rider sits on the saddle, holds the grips and pedals with the crank.
- Four parked cars (hatchback, saloon, pickup, van) you can drive on the roads and squares, on the engine's
  single-track vehicle model: they pull hard from rest and ever less toward 76 km/h, brake before they
  reverse, coast down on drag when you lift off, steer less the faster they go, slide on the handbrake, squat,
  dive and roll on their springs, show their brake lights, slow down on grass, and stop against buildings,
  trees, traffic and the quay edge. A speedometer shows while you are in or on anything. The character is out of sight while
  inside a car or the helicopter.
- A rescue helicopter on the rooftop helipad you can fly over the whole town and harbour, on the engine's
  rotorcraft model: it holds its height and comes to a hover when you let go, lands on any flat ground (and on
  its pad), and refuses to settle on roofs, slopes or the sea. It is a machine made of parts: the main and
  tail rotors turn (faster with power, running down after you leave it), and on foot it is solid by its real
  outline - you walk up to the fuselage, can climb the nose, the cabin roof and the engine cowl, and a pellet
  stops on the fuselage or the tail boom and passes under the boom.
- Crash damage on the cars and the helicopter, by how hard the hit was along the surface it met (scrapes do
  nothing). Light: a bumper and a mirror come off and the body dents. Medium: hood, doors and boot lid fly
  off and the glass shatters. Heavy: the engine smokes, pulls half as hard, tops out lower and drags to one
  side. Wrecked: the engine dies, it burns, whoever is in it is put out beside it. What comes off falls,
  bounces off walls, comes to rest and is cleared after a while (28 pieces at most). A wreck is replaced at
  its parking spot after 30 seconds, sooner once you have walked away, and is grey on the minimap. A
  helicopter with a failing engine sinks; a dead one falls. The helicopter is damaged the same way with its
  own parts: a knock dents the fuselage; a hard landing breaks off the skid of the side it leaned to, and it
  then sits leaning on the other; a wall takes what faced it (the windscreen, which shatters, a door, the tail
  rotor) and then a main blade; without its tail rotor it turns against the pedals; a wreck is burnt, has one
  blade and one skid left and lies over.
- Collisions with weight behind them. A car that hits another car shares the blow by mass: the struck car
  is shoved and spun and slides to a stop on its handbrake, yours is deflected and slowed, both are damaged;
  a car in the traffic is struck exactly like a parked one, and what its driver does then is below. A pedestrian hit by a car is
  thrown as a ragdoll, lies a moment, gets up and walks on. Cones, crates, bins and parcels around town are
  loose: they are knocked away, roll over, stack, come to rest and sleep, and are stood back up once you
  have been away a while. Lamp posts, trees and buildings do not move.
- Pushing things on foot. Walking into a loose thing pushes it along in front of you at a walking pace, the
  slower the heavier it is (a cone hardly slows you, the big breakable crate more than halves your pace); sprinting into it knocks
  it away. A thing held by a wall stops you; nothing is pushed into a wall, and a crate you have jumped onto
  stays put under you. The breakable crates on the streets are loose in the same way. Dummies and hanging
  targets are fixed in the ground.
- One kind of body on foot. The townsfolk walk with the hero's own body and the same step (`src/logic/foot.js`):
  the crowd simulation only says where each wants to go. So they cannot pass through anything the hero
  cannot - buildings, cars parked or in traffic, the helicopter, crates - they walk round what is in their
  way, push a crate they walk into as the hero does, and step up kerbs. Whatever knocks a pedestrian down
  knocks the hero down: a car driven or shoved into them, or something heavy flying fast (a crate, not a
  cone); the hero is thrown as a ragdoll, lies a moment and gets up. The hero and a pedestrian who walk into
  each other both give way.
- A yellow pointer bobs above everything you can get on or into.
- Punching: a click throws a blow and repeated clicks chain a jab, a hook and a high kick (each is a fraction of a
  second cut out of the asset's long combat routines). Things to hit: three training dummies that rock and three
  hanging targets that swing in the dojo yard; crates on the streets that are knocked along when struck and break into shards
  on the third blow; traffic cones that fly, tumble and can be kicked along (walking into one knocks it over).
  Pedestrians flinch, are shoved back and hurry off (nobody is hurt). A hit freezes the game for a few frames,
  knocks the camera, throws sparks and chips, and the struck thing flashes. Broken crates and scattered cones
  come back after a while. The loose cones, crates, bins and parcels can be hit too: a blow sends them off.
- Weapons: a wooden sword, a baseball bat and a slingshot lie about town over a glowing ring (all three in front
  of the spawn; more in the dojo yard, the market, the urban block and on the quay). Walk up and press `E`: it
  goes into the right hand and follows every swing. You carry two besides your fists; a third takes the place of
  the one in hand, which is left where the new one lay. The sword is quick and long (slash, cut); the bat is
  slower, sweeps almost a half circle and sends things much farther (swing, smash); the slingshot looses a pellet
  that flies flat and fast: for its first half second the pull on it is slight (2 m/s²), so within its effective
  range it keeps to the straight line from the hand to its mark (a tap: 36 m/s, 18 m; fully drawn: 66 m/s, 33 m,
  0.22 m of drop at 30 m, which the launch takes out), and past that it comes down quickly (22 m/s²). It is drawn
  as a short bright streak. Hold the attack button to draw the sling, let go to loose: a tap is the least shot,
  0.9 s is a full draw, and the draw adds speed, range and force. A ring round the crosshair closes as it is
  drawn (gold when full) and the hero's arm comes back with it. Hold the right mouse button (or the 瞄 button) to
  aim: the camera comes in over the right shoulder with a crosshair, the view looks freely up and down, the hero
  turns with it and walks slowly, strafing; the pellet leaves from beside that shoulder and its launch is solved
  so it passes through the point the crosshair is on (a target, a wall, a roof edge, the ground; with nothing on
  it, the point 30 m along it). The mark turns gold on something that can be struck, red with a bar when something
  close by stands between the hand and the point, and four strokes flash round it when a pellet strikes. Letting
  go of the aim with the sling drawn lets it down without a shot. A point out of reach gets the lob that carries
  farthest. Without aiming, a shot
  goes the way the camera looks and is aimed for you at a target near dead ahead within 22 m (leading a walking
  pedestrian). Pellets stop at walls, parked vehicles and the ground. A row at the bottom
  of the screen shows what is carried and what is in hand. Taken weapons are put out again after 20 seconds.
- One kind of car. The six cars of the street traffic (a patrol car, a taxi, a delivery car, an ambulance,
  a broadcast van, a pickup) are built by the same factory as the parked ones and are in the same list: wheels
  that roll and steer, a body that leans and dives, panels that dent, parts that come off, a roof to jump
  onto. The engine's traffic network is the driver: it decides lane, place and speed (signals, following
  distance), and the car follows that point with its own two axles. What the network cannot see, the driver
  does: brakes for whatever is in the lane (a parked car, you), stops short of it, and pulls out around it
  when there is room on the road. A traffic car that is hit leaves the network and slides like any car; its
  driver sits a moment with the hazard lights on, then drives it back to the lane with the same car model you
  drive, backing round if it was spun (a car that barely runs is left where it is and cleared away once
  nobody is looking; a wreck burns and is cleared like any wreck). The mount key next to a traffic car takes
  it: it is an ordinary car from then on and stays where you leave it, and another one joins the traffic
  out of sight, so six keep driving. At most four taken cars stand about; beyond that the one left longest
  goes when you are not looking.
- Ambient life from the engine's simulations: pedestrians who wait at the zebra crossings, and a flock of
  gulls over the harbour.
- A day and night cycle (one day is twelve minutes): the sun crosses the sky, dusk turns warm, the moon takes
  over as the shadow-casting light, and street lamps, lit details on the buildings and car lamps come on.
- Weather that turns by itself and can be switched: clear, overcast, rain (streaks, splash rings, a dark glossy
  road that takes a minute to dry), fog (tens of metres of view) and snow (flakes, the ground whitening as it
  settles). Clouds, haze, light and shadow depth follow; trees sway harder in wind on WebGPU. What comes next
  and how long it stays is drawn by chance, and the hour sets the odds: fog belongs to dawn, snow falls only
  between 20:00 and 08:00, the sky is most often clear around midday, rain comes mostly in the afternoon and
  evening. Nothing jumps: it clouds over before it rains or snows.
- Random events on top of the weather: a thunderstorm in the rain (lightning flashes, each followed by thunder,
  sooner and louder the nearer it struck), a gust of wind, a shooting star on a clear night, a rainbow when
  rain ends under a low sun. Each says a line as it starts.
- The chance is seeded: `?seed=7` repeats a run, `?hour=5.5` and `?weather=fog` choose the hour and the weather
  it starts with.
- Photo mode: cycle through the engine's stylized post-processing filters.

## Controls

| | Keyboard / mouse | Touch |
|---|---|---|
| Move | `W` `A` `S` `D` or arrow keys | on-screen joystick |
| Sprint (on foot) | hold `Shift` | push the joystick to its outer ring |
| Jump (on foot) | `Space` | 跳 button (touch screens only) |
| Look around | drag, or `Q` / `R` (`Q` with a weapon in hand puts it down instead) | drag |
| Get on the bicycle, into a car or the helicopter (stand next to it), and out again | `E` or `F` | the first button: 骑车 / 上车 / 登机, then 下车 / 离机 |
| Pick up a weapon lying in reach (the nearer of it and a vehicle wins) | `E` or `F` | the same button: 捡木剑 / 捡球棒 / 捡弹弓 |
| Attack (on foot; keep clicking to chain: jab, hook, kick with the fists; hold a direction to aim a blow; with the slingshot: hold to draw, let go to loose, a tap is the quick least shot; not aiming, it aims itself) | left click once the mouse is captured, or `J` | 打 button (touch screens only) |
| Aim the slingshot (on foot, with it in hand; let go to stop) | hold the right mouse button once the mouse is captured; move the mouse to place the crosshair | hold 瞄 (shown only with the slingshot in hand) and drag it, or drag the view with another finger |
| Fire where the crosshair is (while aiming) | hold the left button or `J` to draw (about 0.9 s to full), let go to fire; a click is a quick weak shot; let go of the right button first to cancel | hold 打 and lift it; lift 瞄 first to cancel |
| Fists / first weapon / second weapon | `1` / `2` / `3` | tap its place in the row above the buttons |
| Put down the weapon in hand | `Q` | 放下 in the same row |
| Show a combat move (on foot, standing still; press again for the next one; moving cancels) | `G` | 耍一套 button |
| Photo filter | `P` | 滤镜 button |
| Next weather (晴 → 阴 → 雨 → 雾 → 雪) | `T` | tap the weather in the top-right corner |
| Run the clock forward three hours | `N` | tap the clock in the top-right corner |

| | Keyboard | Touch |
|---|---|---|
| Bicycle | `W` pedal, `S` brake, `A` / `D` steer, hold `Shift` to pedal harder (1.3 times the top speed) | joystick; its outer ring pedals harder |
| Car | `W` throttle, `S` brake (reverse once stopped), `A` / `D` steer, `Space` handbrake | joystick; hold 手刹 for the handbrake |
| Helicopter: up / down | `Space` / `Shift` | 升 / 降 buttons (shown only while flying) |
| Helicopter: nose down / up (fly forward / back) | `W` / `S` | joystick up / down |
| Helicopter: turn | `A` / `D` | joystick left / right |
| Helicopter: slide sideways (bank) | `Z` / `C` | — (it banks into turns by itself) |

You can step off the bicycle at a jog, out of a car once it has nearly stopped, and out of the helicopter only
when it has landed and stands still. The helicopter can be boarded from the street beside its rooftop pad or,
after a jump onto the pad, from the pad itself; stepping out on the pad puts you on the pad.
`Space` and `Shift` jump and sprint only on foot; in the helicopter they are up and down.
The first click on the view captures the mouse (and is not a punch); every click after it is. A blow turns to the
nearest thing in reach in front of the character; the body stands still for the moment it takes.

## Rendering backends

The engine negotiates WebGPU first and falls back to WebGL2 (then to a CPU rasteriser) automatically.
The full set of stylized filters (woodblock, oil paint, halftone, crosshatch, stained glass, CRT, duotone,
halation, tilt-shift, dithering, cel shade) is available on WebGPU. The engine's WebGL2 renderer does not
implement those filters, so on WebGL2 photo mode cycles the looks that backend does support (cel shade,
film, monochrome, warm grade, prism). Append `?backend=webgl2` to the URL to force the fallback.

## Running locally

It is a plain static site — no build step.

```sh
python3 -m http.server 8080
# open http://localhost:8080
```

The engine build is vendored in `vendor/stage` (version in `vendor/stage/VERSION`).
`scripts/vendor-engine.sh [version]` refreshes it from npm.

## Tests

Pure game logic (layout, collision, input mapping, mount state machine, driving, the powertrain, flying, walking / sprinting /
jumping and what can be stood on, the light balance that keeps shadows visible, the clock, sun path, the seeded weather and its hour rules, the random events and their conditions and rates, camera, filter cycle, stride phase, action state, poses, bicycle fit) is unit-tested with Node's built-in runner; the layout tests
measure the real engine-generated geometry, and `test/hero.test.mjs` runs the character rig against the real
engine build and the real asset (feet stay planted while walking, feet and hands stay on the pedals and grips
while riding). `test/drive.test.mjs` and `test/flight.test.mjs` drive a car and fly the helicopter with the
engine's real simulations against the real town colliders: pull away, brake, hit a wall, stop at the quay;
take off from the pad, cross the town, land, step out. `test/damage.test.mjs`, `test/effects.test.mjs`
and `test/crash.test.mjs` cover the damage stages, the particle and debris budgets, and whole crashes in a
real engine scene (parts off, dents in and out again, rider put out, wreck respawn; the helicopter's own parts, and its outline as what feet and rays meet). `test/impact.test.mjs` and
`test/knocks.test.mjs` cover collisions: momentum shared by mass, a stack of boxes that rests and sleeps in the solver,
a pedestrian thrown and back on their feet with the engine's crowd running, a parked car shoved, a row
of cones scattered; each kind of loose thing pushed on foot, a crate against a wall, a pedestrian going round a crate and pushing one, a crate felling the hero and a pedestrian alike (`test/push.test.mjs` and `test/people.test.mjs` hold the rules). `test/traffic.test.mjs` covers the traffic as real cars: wheels that roll as far as the
car goes, the steering a bend asks for, a parked car driven around, a struck car's driver waiting and driving
back with the real car model, a wreck cleared, a car taken by the player and its replacement out of sight. `test/foot.test.mjs` walks, sprints and jumps the body
against the same colliders: up onto the helipad from the street, across it and off the far edge; a 3 m wall still blocks.
`test/combat.test.mjs` covers the combo chain, who a blow reaches, crates, cones, frozen frames and camera shake, and
plays every move against the real asset (the striking limb is at full reach when the blow is counted).
`test/weapons.test.mjs` covers what is carried (two places, one of a kind, swapping, dropping, switching), which
pickup is offered, how the sword and the bat differ, where a quick shot at nothing comes down, what a shot is aimed
at, and what stops a pellet. `test/aim.test.mjs` covers aiming: when the mode is on, its easing, the shoulder view and
its limits, the crosshair's ray against targets, walls, tops and the ground, the charge curve and the draw (tap, hold,
cancel), the pellet's drop at ranges, that a solved launch passes within 3 cm of its point at 10, 20 and 30 m and
bows under 8 cm off the straight line within the effective range, leading a walker, the lob for a point out of
reach, where the pellet leaves from, and when its way to the point is blocked.

```sh
node --test 'test/*.test.mjs'
node scripts/smoke.mjs --chrome /path/to/chrome   # headless boot check: fails on any console error, drives a crash and a knock-down
# the same boot, then a scripted fight: a dummy, a crate, a cone, a target and a pedestrian must each react,
# then the weapons: picked up, swung, shot, switched and put down, through the game's own keys
node scripts/smoke.mjs --chrome /path/to/chrome --eval "$(cat scripts/checks/combat.js)"
# the same boot, then the slingshot is aimed: over the shoulder, the crosshair put on a dummy, on bare ground near
# and far, on open air 30 m off, on a wall top and on the sky; each pellet must go where the crosshair was, flat.
# The sling is drawn by holding (ring, full, cancel, harder hit), then through the mouse, J, and the 瞄 and 打 buttons
node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/aim.js)"
# the same boot, then the traffic: wheels roll and steer, the crosshair and a pellet stop at a traffic car, a parked
# car is driven into one (dented, shoved off its lane, driven back by its driver), another is taken with the mount
# key, driven, left and jumped onto, and a replacement joins the traffic
node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/traffic.js)"
# the same boot, then things are pushed on foot: each kind of loose thing walked into goes along at a walking pace,
# slower the heavier; a sprint knocks a crate away; a crate against a wall stops there; one can be stood on
node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/push.js)"
# the same boot, then the townsfolk as bodies: one goes round a crate put in the way, one pushes a crate, none walks
# through a car; a thrown crate knocks down a pedestrian and the hero by the same steps; the two give way to each
# other; a pellet strikes a pedestrian
node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/people.js)"
# the same boot, then the helicopter: parked with every part on; flown, both rotors turn with no shape rebuilt; let
# fall, it loses a skid, is dented and leans; on foot the hero, the crosshair's ray and a pellet stop at its fuselage
node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/heli.js)"
# the same boot, then the stage is resized (wide, odd, upright, huge, tiny): the canvas must follow in size and aspect
node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --eval "$(cat scripts/checks/resize.js)"
```

## Layout

```
index.html            page, import map, the whole UI (hint line, clock and weather, joystick, three buttons, a jump
                      button on touch screens, two more while flying, the crosshair and the aim button)
src/main.js           wiring and the frame step
src/boot.js           engine creation and putting it on the page (the engine owns the canvas, its size and the loop)
src/world.js          sky, sun, terrain, water, districts, trees
src/sky.js            time of day, weather and events applied to the engine: light, clouds, haze, rain, snow, lamps,
                      the lightning flash, the shooting star, the rainbow
src/sound.js          thunder: rendered by the engine's synthesizer, played with Web Audio
src/hero.js           the player character: glTF load, gait + IK posing, combat clips
src/character.js      primitive-built chibi for the ambient pedestrians
src/player.js         on-foot (walk, sprint, jump) and riding movement, the show-a-move action
src/bike.js           bicycle mesh and dynamics
src/car.js            car meshes, driving
src/heli.js           the helicopter: built from parts, flying, rotors turning, dents, parts off, its outline as colliders
src/wrecks.js         crash damage applied to cars and helicopter: parts off, dents, glass, smoke, respawn
src/debris.js         pooled detached parts: fall, bounce off the town, rest, fade
src/puffs.js          smoke, fire and sparks as one billboard batch
src/knocks.js         car into car, anything into the loose props, things pushed on foot, the townsfolk and the hero as bodies
                      (walking among walls, cars and loose things, stepping out of each other, knocked down and up again)
src/props.js          cones, crates, bins, parcels: looks, how a knocked-over one is shown, a loose thing as body + collider
src/bodies.js         the one place loose bodies are simulated (boxes, pushers, jointed figures, contacts)
src/marker.js         the pointer above things you can operate
src/combat.js         the attack button, blows landing, pedestrians being shoved, hit-stop and camera shake
src/targets.js        things to hit: dummies, hanging targets, breakable crates (loose bodies), traffic cones
src/hitfx.js          sparks and chips at the point of a hit
src/weapons.js        the three weapons: lying about, in the hand, the slingshot's pellets
src/traffic.js        the street traffic: the network's agents as drivers of ordinary cars, knocked, taken, replaced
src/ambient.js        pedestrians, birds, the signals' lamps
src/photo-mode.js     filter presets
src/input.js          keyboard, mouse buttons, joystick, drag
src/ui.js             hint line and buttons
src/logic/*.js        engine-free logic: layout table, collision, input, mount (one state machine for bicycle,
                      cars and helicopter), drive, powertrain (pedals, pull curve, steering limit), damage (stages, what each costs, which parts of a car and of the helicopter come off), push (how fast a thing goes when walked into, what knocks someone down), people (a walker's wish as input, bodies stepping apart, patience and the way round), impact (shared blows, falls, sleep), traffic (lanes, a car following one, what a driver does about obstacles and knocks, replacements), puffs, panelbox, flight, foot (walk, sprint, jump,
                      standable surfaces), light, weather (clock, sun, seeded weather states), events (storm, gust, shooting star, rainbow), attitude, camera, filter cycle, stride phase (gait),
                      action state, body poses, bicycle fit, combat (moves, combo chain, swing arcs, impact, shake),
                      weapons (what is carried and held, pickups in reach, the pellet's arc and aim),
                      aim (the aim mode, its over-the-shoulder view, what the crosshair's ray meets)
assets/               the one bundled asset (player character, CC BY-NC 4.0)
```

To add a district, add a row to `DISTRICTS` in `src/logic/layout.js`; to park another car, add a row to `CARS`;
to stand another cone or crate somewhere, add a row to `PROPS`.

## License & Attribution

Non-commercial demo: code is MIT / `@holtjs/stage` is Apache-2.0; `assets/cozy28_combat_stage.glb` is adapted from
[`tettat/hajimi-3d-lab`](https://github.com/tettat/hajimi-3d-lab) under **CC BY-NC 4.0** (see
[`CREDITS.md`](./CREDITS.md) and [`LICENSE`](./LICENSE)).
