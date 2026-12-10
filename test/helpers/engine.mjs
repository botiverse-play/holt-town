// Lets Node resolve the bare `@holtjs/stage/*` specifiers the browser gets from the import map,
// so engine-facing modules in src/ can be exercised against the vendored engine build.
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const vendor = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../vendor/stage');

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@holtjs/stage/')) {
      const file = path.join(vendor, `${specifier.slice('@holtjs/stage/'.length)}.js`);
      return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

/** A scene on the engine's software backend: enough for transforms, IK and the Animator. */
export async function createTestScene() {
  const { createEngine } = await import('@holtjs/stage/entity');
  const engine = await createEngine({ width: 64, height: 64, backendPreference: 'software' });
  return { engine, scene: engine.activeScene };
}
