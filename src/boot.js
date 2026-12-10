// Engine boot. The engine picks the backend (WebGPU -> WebGL2 -> software), owns the canvas inside
// `host`, keeps its size on the host's and runs the frame loop; what is left here is the game's own.
import { createEngine } from '@holtjs/stage/entity';

const MAX_LONG_SIDE = 1600;

export async function bootEngine(host, { forceBackend } = {}) {
  const options = { msaaSamples: 4 };
  if (forceBackend) options.backendPreference = forceBackend;
  const engine = await createEngine(options);
  // Even sizes keep every post-processing chain happy; the engine's own fit rounds to any integer.
  const even = () => engine.resize(engine.width & ~1, engine.height & ~1);
  const { canvas } = engine.attach(host, { maxLongSide: MAX_LONG_SIDE, onResize: even });
  even();
  canvas.id = 'scene'; // carried over to the new canvas if the engine changes backend
  canvas.setAttribute('aria-label', 'Holt Town');
  return { engine, scene: engine.activeScene };
}
