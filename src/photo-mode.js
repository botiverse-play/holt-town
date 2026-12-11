// Photo mode: cycles the engine's stylized post-processing filters and back to none.
import { createFilterCycle } from './logic/photo.js';

// 'aces' is the curve the town's light was balanced under: until engine 0.89.12 the WebGL2 renderer drew
// that kind of curve when asked for 'agx'. The real 'agx' is flatter and paler (lit grass a tenth darker,
// every colour nearer grey), on both backends alike.
const BASE = {
  toneMapping: 'aces',
  vignette: { intensity: 0.1, smoothness: 0.6 },
};

/** Every entry is plain scene.postProcessing data: nothing here but engine options. */
const STYLIZED = [
  { id: 'woodblock', label: '木版画', options: { woodblock: { enabled: true, mode: 'ukiyo-e', colorBlocks: 6 } } },
  { id: 'kuwahara', label: '油画', options: { kuwahara: { enabled: true, radiusPx: 4 } } },
  { id: 'halftone', label: '半调网点', options: { halftone: { enabled: true, mode: 'cmyk', dotPitchPx: 6 } } },
  { id: 'crosshatch', label: '素描排线', options: { crosshatch: { enabled: true, linePitchPx: 6 } } },
  { id: 'stainedGlass', label: '彩色玻璃', options: { stainedGlass: { enabled: true, cellSizePx: 16 } } },
  { id: 'retroCrt', label: '复古显像管', options: { retroCrt: { enabled: true, pixelSize: 3 } } },
  { id: 'duotone', label: '双色调', options: { duotone: { enabled: true, mode: 'cyanotype' } } },
  { id: 'halation', label: '胶片光晕', options: { halation: { enabled: true, intensity: 0.7 } } },
  { id: 'tiltShift', label: '移轴微缩', options: { tiltShift: { enabled: true, focusPos: 0.56, bandHalfWidth: 0.16 } } },
  { id: 'dithering', label: '有序抖动', options: { dithering: { enabled: true, levels: 5, strength: 1 } } },
  { id: 'celShade', label: '赛璐珞', options: { celShade: { enabled: true, bands: 4 } } },
];

/**
 * The WebGL2 renderer does not implement the stylized filters (it only reads tone mapping, grading,
 * vignette, grain, chromatic aberration, split toning and a per-mesh cel shade), so the fallback
 * backend gets the looks that actually render there.
 */
const WEBGL2_SET = [
  { id: 'celShade', label: '赛璐珞', options: { celShade: { enabled: true, bands: 4, rimIntensity: 0.5, blend: 1 } } },
  {
    id: 'film', label: '老胶片',
    options: {
      filmGrain: { enabled: true, intensity: 0.12 },
      splitToning: { enabled: true, shadowColor: 0x1d3b5c, highlightColor: 0xffc98a, intensity: 0.5 },
      vignette: { intensity: 0.38, smoothness: 0.6 },
    },
  },
  {
    id: 'noir', label: '黑白',
    options: {
      colorGrading: { saturation: 0, contrast: 1.3 },
      filmGrain: { enabled: true, intensity: 0.1 },
      vignette: { intensity: 0.42, smoothness: 0.55 },
    },
  },
  {
    id: 'sunset', label: '暖阳',
    options: { colorGrading: { temperature: 0.55, saturation: 1.25, contrast: 1.08 }, vignette: { intensity: 0.2, smoothness: 0.6 } },
  },
  {
    id: 'prism', label: '棱镜色散',
    options: { chromaticAberration: { enabled: true, intensity: 0.012 }, vignette: { intensity: 0.25, smoothness: 0.6 } },
  },
];

export function createPhotoMode(scene, backend) {
  const filters = backend === 'webgl2' ? WEBGL2_SET : STYLIZED;
  const cycle = createFilterCycle(filters.map((f) => f.id));
  const apply = (id) => {
    const filter = filters.find((f) => f.id === id);
    // The engine reads this object every frame; replacing it is all a runtime toggle needs.
    scene.postProcessing = filter ? { ...BASE, ...filter.options } : { ...BASE };
    return filter ? filter.label : null;
  };
  apply(null);
  return {
    filters,
    get current() {
      return cycle.current;
    },
    /** Advance to the next filter; returns its label, or null when back to "none". */
    next() {
      return apply(cycle.next());
    },
  };
}
