# Holt Town · 霍尔特小镇

A small explorable 3D town that runs in the browser. It is the acceptance game for the
[`@holtjs/stage`](https://www.npmjs.com/package/@holtjs/stage) engine: every building, prop, vehicle,
character, texture and animation is generated procedurally at run time by the engine — the repository
contains no model, image or audio files.

## What is in it

- A walkable town on painted terrain (roads, pavements, squares, gravel paths), with a harbour, a physical sky,
  sun light and cascaded shadows.
- 17 districts assembled from all 18 of the engine's procedural scene kits: central junction (transit),
  market, urban block, pagoda garden, dojo, conservatory, archive, harbour, railway station, roadside stop,
  forge, old fort (siege), observatory, camp, civic corner, quarry and airship port; service vehicles drive
  the streets.
- A chibi player character with a composed face, third-person follow camera.
- A bicycle you can ride.
- Ambient life from the engine's simulations: signalled traffic, pedestrians who wait at the zebra crossings,
  and a flock of gulls over the harbour.
- Photo mode: cycle through the engine's stylized post-processing filters.

## Controls

| | Keyboard / mouse | Touch |
|---|---|---|
| Move | `W` `A` `S` `D` or arrow keys | on-screen joystick |
| Look around | drag, or `Q` / `R` | drag |
| Mount / dismount the bicycle (stand next to it) | `E` or `F` | 骑车 / 下车 button |
| Photo filter | `P` | 滤镜 button |

On the bicycle: `W` pedals, `S` brakes, `A` / `D` steer.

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

Pure game logic (layout, collision, input mapping, mount state machine, camera, filter cycle) is unit-tested
with Node's built-in runner; the layout tests measure the real engine-generated geometry.

```sh
node --test 'test/*.test.mjs'
node scripts/smoke.mjs --chrome /path/to/chrome   # headless boot check: fails on any console error
```

## Layout

```
index.html            page, import map, the whole UI (hint line, joystick, two buttons)
src/main.js           wiring and the frame step
src/boot.js           engine creation, canvas ownership per backend, frame loop
src/world.js          sky, sun, terrain, water, districts, trees
src/character.js      chibi builder and walk / idle / cycling poses
src/player.js         on-foot and riding movement
src/bike.js           bicycle mesh and dynamics
src/ambient.js        traffic, pedestrians, birds
src/photo-mode.js     filter presets
src/input.js          keyboard, joystick, drag
src/ui.js             hint line and buttons
src/logic/*.js        engine-free logic: layout table, collision, input, mount, camera, filter cycle
```

To add a district, add a row to `DISTRICTS` in `src/logic/layout.js`.

## License

Game source: MIT. Vendored engine: Apache-2.0. See `LICENSE`.
