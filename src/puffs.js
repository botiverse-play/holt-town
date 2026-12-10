// Draws the puff pool (src/logic/puffs.js) as one batch of camera-facing soft sprites: the engine's
// billboard batch, which both the WebGPU and the WebGL2 renderer draw. (The engine's own particle
// component is drawn by the WebGPU renderer only.)
import { BillboardBatchRenderer3D } from '@holtjs/stage/entity';
import { PUFF_KINDS, createPuffs, emitPuffs, puffOpacity, puffSize, stepPuffs } from './logic/puffs.js';

/** A round sprite that is solid in the middle and fades to nothing at the rim. */
function softDisc(size = 32) {
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.min(1, Math.hypot(x - half, y - half) / half);
      const a = (1 - d * d) ** 2;
      const o = (y * size + x) * 4;
      data[o] = 255;
      data[o + 1] = 255;
      data[o + 2] = 255;
      data[o + 3] = Math.round(a * 255);
    }
  }
  return { width: size, height: size, data, filter: 'linear', version: 1 };
}

export function createPuffLayer(scene, capacity = 160) {
  const pool = createPuffs(capacity);
  const entity = scene.createRootEntity('Puffs');
  const batch = entity.addComponent(BillboardBatchRenderer3D);
  batch.configure({
    map: softDisc(),
    mode: 'spherical',
    atlasCols: 1,
    atlasRows: 1,
    alphaMode: 'BLEND',
    unlit: true,
    anchorY: 0.5,
    capacity,
    castShadow: false,
    receiveShadow: false,
    frustumCulled: false,
  });
  batch.allocate(capacity, 0);
  /** Which life each drawn slot shows: its colour is only set again when that changes. */
  const shown = new Uint32Array(capacity);

  return {
    pool,
    emit: (kind, n, x, y, z, vx, vy, vz) => emitPuffs(pool, kind, n, x, y, z, vx, vy, vz),
    update(dt) {
      const n = stepPuffs(pool, dt);
      if (n === 0 && batch.count === 0) return;
      batch.allocate(capacity, n);
      for (let i = 0; i < n; i++) {
        const size = puffSize(pool, i);
        batch.setPositionAt(i, pool.x[i], pool.y[i], pool.z[i]);
        batch.setSizeAt(i, size, size);
        if (shown[i] !== pool.born[i]) {
          shown[i] = pool.born[i];
          batch.setColorAt(i, PUFF_KINDS[pool.kind[i]].color);
        }
        batch.setTileAt(i, 0, puffOpacity(pool, i));
      }
    },
  };
}
