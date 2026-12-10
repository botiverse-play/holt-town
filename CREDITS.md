# Credits & Non-Commercial Attribution

## 3D Chibi Base Character & Retargeted Optical Combat Mocap (`assets/cozy28_combat_stage.glb`)

- **Upstream Source**: [`tettat/hajimi-3d-lab`](https://github.com/tettat/hajimi-3d-lab) (`assets/doll/cozy_28_combat_mocap/cozy28_combat_mocap.glb`, repacked to core uncompressed glTF 2.0 for zero-WASM `@holtjs/stage/gltf` WebGPU loading).
- **License**: **[CC BY-NC 4.0 (Attribution-NonCommercial 4.0 International)](https://creativecommons.org/licenses/by-nc/4.0/)** — strictly for non-commercial demonstration, research, and educational use.
- **Included Mocap Clips**: Retargeted optical motion-capture sequences originally derived from Bandai Namco Research Motion Dataset, CMU Graphics Lab Motion Capture Database (`#135` Karate), and SFU Motion Capture Database (see upstream `CREDITS.md` for full dataset citations).
- **Use in this game**: the player character. The file is bundled unmodified; it is scaled at load time, and its twelve combat clips are played by the "show a move" action (`G`). The character's idle, walk and bicycle-riding motion is not part of the asset: it is posed procedurally by `src/hero.js`.

## Engine & Procedural Town / Character-Motion Code (`index.html`, `src/`, `vendor/stage/`)

- **3D WebGPU Engine**: [`@holtjs/stage`](https://www.npmjs.com/package/@holtjs/stage) (`Apache-2.0`; scene kits, terrain, sky, traffic / pedestrian / flock simulations, glTF loader, GPU vertex skinning, `ProceduralGait3D`, `solveTwoBoneIk3D`, `Animator`).
- **Town Layout, Bicycle, Procedural Gait / Riding Pose & Game Logic (`src/`, `test/`, `scripts/`)**: `MIT` License (non-commercial demo repository due to bundled `CC BY-NC 4.0` character asset).
