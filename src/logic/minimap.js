// Pure maths for the minimap: north is up, the sea (south, +Z) is at the bottom.

/** A square map of `size` pixels showing world X and Z in [-extent, extent]. */
export function createMapFrame(size, extent) {
  const scale = size / (2 * extent);
  return {
    size,
    extent,
    scale,
    /** World (x, z) to map pixels; +X is right, +Z is down. */
    toMap(x, z) {
      return [(x + extent) * scale, (z + extent) * scale];
    },
  };
}

/** Clamp a map point into the map with a margin, so far-away icons stick to the edge instead of vanishing. */
export function clampToMap(frame, px, py, margin = 4) {
  const lo = margin;
  const hi = frame.size - margin;
  return [Math.max(lo, Math.min(hi, px)), Math.max(lo, Math.min(hi, py))];
}

/**
 * Rotation (radians, clockwise from "up") for the player arrow.
 * World yaw 0 faces +Z (south, down on the map); yaw grows toward +X.
 */
export function arrowRotation(yaw) {
  return Math.PI - yaw;
}
