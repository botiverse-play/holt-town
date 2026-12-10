// Builds the town's static colliders in Node from the real engine geometry generators,
// the same way src/world.js does in the browser.
import assert from 'node:assert/strict';
import * as L from '../../src/logic/layout.js';
import { createCollisionWorld } from '../../src/logic/collision.js';
import * as pbr from '../../vendor/stage/pbr3d.js';

/** Kit id -> engine geometry generator, so tests measure the real art footprints. */
export const GENERATORS = {
  harbor: pbr.createProceduralHarborGeometry3D,
  market: pbr.createProceduralMarketGeometry3D,
  pagoda: pbr.createProceduralPagodaGeometry3D,
  railway: pbr.createProceduralRailwayKitGeometry3D,
  camp: pbr.createProceduralCampGeometry3D,
  civic: pbr.createProceduralCivicKitGeometry3D,
  transit: pbr.createProceduralTransitGeometry3D,
  roadside: pbr.createProceduralRoadsideKitGeometry3D,
  forge: pbr.createProceduralForgeGeometry3D,
  observatory: pbr.createProceduralObservatoryGeometry3D,
  quarry: pbr.createProceduralQuarryGeometry3D,
  conservatory: pbr.createProceduralConservatoryGeometry3D,
  archive: pbr.createProceduralArchiveGeometry3D,
  'airship-port': pbr.createProceduralAirshipPortGeometry3D,
  'urban-block': pbr.createProceduralUrbanBlockGeometry3D,
  dojo: pbr.createProceduralDojoKitGeometry3D,
  siege: pbr.createProceduralSiegeGeometry3D,
  'service-craft': pbr.createProceduralServiceCraftGeometry3D,
  rock: pbr.createProceduralRockGeometry3D,
};

export function footprint(piece) {
  if (piece.kit === 'box') {
    const [w, , d] = piece.size;
    return { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2, maxY: piece.size[1] };
  }
  const gen = GENERATORS[piece.kit];
  assert.ok(gen, `no generator for kit ${piece.kit}`);
  return L.footprintOf(gen({ preset: piece.preset, ...(piece.opts || {}) }).vertices);
}

export const pieces = L.flattenPieces();
export const pieceColliders = pieces.flatMap((p) => L.pieceColliders(p, footprint(p)));
