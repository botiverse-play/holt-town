// Engine boot: backend negotiation (WebGPU -> WebGL2 -> software), canvas ownership and the frame loop.
import { createEngine } from '@holtjs/stage/entity';

const MAX_LONG_SIDE = 1600;

/** Pick a fixed backing-store size from the viewport (the renderer cannot be resized later). */
export function pickRenderSize(viewW, viewH, dpr) {
  const scale = Math.min(dpr || 1, 2);
  let w = Math.max(320, Math.round(viewW * scale));
  let h = Math.max(240, Math.round(viewH * scale));
  const long = Math.max(w, h);
  if (long > MAX_LONG_SIDE) {
    w = Math.round((w * MAX_LONG_SIDE) / long);
    h = Math.round((h * MAX_LONG_SIDE) / long);
  }
  // Even sizes keep every post-processing chain happy.
  return { width: w & ~1, height: h & ~1 };
}

/**
 * A software WebGPU adapter (SwiftShader / llvmpipe) often cannot present its swapchain to the page
 * compositor, which shows up as a blank canvas. Hardware WebGL2 is the better choice there.
 */
async function hasOnlySoftwareWebGpu() {
  try {
    if (!navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return false;
    const info = adapter.info || {};
    const text = `${info.vendor || ''} ${info.architecture || ''} ${info.device || ''} ${info.description || ''}`;
    return Boolean(adapter.isFallbackAdapter) || /swiftshader|llvmpipe|lavapipe/i.test(text);
  } catch {
    return false;
  }
}

function styleCanvas(canvas) {
  canvas.id = 'scene';
  canvas.setAttribute('aria-label', 'Holt Town');
  return canvas;
}

/**
 * Create the engine and a presenter that always draws on a canvas inside `host`,
 * whichever backend ended up active (and even if the engine switches backend later).
 */
export async function bootEngine(host, { forceBackend } = {}) {
  const { width, height } = pickRenderSize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  const options = { width, height, msaaSamples: 4 };
  if (forceBackend) options.backendPreference = forceBackend;
  else if (await hasOnlySoftwareWebGpu()) options.backendPreference = 'webgl2';
  const engine = await createEngine(options);

  let canvas = null;
  let canvasBackend = null;

  function mountCanvasFor(backend) {
    if (canvas) canvas.remove();
    const own = backend === 'webgl2' && engine.renderer && engine.renderer.canvas;
    canvas = own && own.tagName === 'CANVAS' ? own : document.createElement('canvas');
    if (canvas !== own) {
      canvas.width = width;
      canvas.height = height;
    }
    styleCanvas(canvas);
    host.prepend(canvas);
    canvasBackend = backend;
  }

  function present() {
    if (canvasBackend !== engine.backend) mountCanvasFor(engine.backend);
    engine.renderToCanvas(canvas);
    // The engine may have swapped WebGPU for WebGL2 inside renderToCanvas.
    if (canvasBackend !== engine.backend) {
      mountCanvasFor(engine.backend);
      engine.renderToCanvas(canvas);
    }
  }

  return { engine, scene: engine.activeScene, width, height, present, getCanvas: () => canvas };
}

/** requestAnimationFrame loop with clamped dt; pauses while the tab is hidden. */
export function startLoop(step) {
  let last = performance.now();
  let stopped = false;
  function frame(now) {
    if (stopped) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    if (document.visibilityState !== 'hidden') step(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return () => {
    stopped = true;
  };
}
