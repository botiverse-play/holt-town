// The bobbing pointer that hangs over something the player can operate, so it can be found from afar.
import { MeshRenderer, PhysicalMaterial3D, createConeGeometry, createCylinderGeometry } from '@holtjs/stage/entity';

let shared = null;

/** `beam` (metres) adds a thin column of light above the pointer so it can be seen over the rooftops. */
export function createMarker(scene, name, size = 1, beam = 0) {
  if (!shared) {
    shared = {
      geometry: createConeGeometry(0.22, 0.42, 16),
      material: new PhysicalMaterial3D({ color: 0xffc83d, roughness: 0.4, metalness: 0, emissive: 0xffc83d, emissiveIntensity: 1.6 }),
    };
  }
  const root = scene.createRootEntity(name);
  const pointer = root.createChild('Pointer');
  pointer.transform.setRotationEuler(Math.PI, 0, 0);
  pointer.transform.setScale(size, size, size);
  const mr = pointer.addComponent(MeshRenderer);
  mr.geometry = shared.geometry;
  mr.material = shared.material;
  mr.castShadow = false;
  if (beam > 0) {
    const column = root.createChild('Beam');
    column.transform.setPosition(0, 0.4 + beam / 2, 0);
    const cr = column.addComponent(MeshRenderer);
    cr.geometry = createCylinderGeometry(0.07 * size, 0.07 * size, beam, 8);
    cr.material = shared.material;
    cr.castShadow = false;
  }
  return { root, time: 0, destroy: () => root.destroy() };
}

/** Show the marker bobbing at (x, y, z), or hide it. */
export function updateMarker(marker, dt, visible, x, y, z) {
  marker.root.isActive = visible;
  if (!visible) return;
  marker.time += dt;
  marker.root.transform.setPosition(x, y + Math.sin(marker.time * 3) * 0.12, z);
  marker.root.transform.setRotationEuler(0, marker.time * 1.6, 0);
}
