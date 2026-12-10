// The town's districts built in Node by src/world.js itself, on the engine's software backend: the same
// components, placed the same way, describing their own shape, as in the browser.
import * as L from '../../src/logic/layout.js';
import { createTestScene } from './engine.mjs';

const { buildDistricts } = await import('../../src/world.js');
const { scene } = await createTestScene();

export const districts = buildDistricts(scene);
export const pieces = L.flattenPieces();
/** What stands on the ground: walls for anything that walks, drives or flies. */
export const pieceColliders = districts.colliders;
/** Parts that start above head height: only an aircraft meets these. */
export const pieceRoofs = districts.roofs;
