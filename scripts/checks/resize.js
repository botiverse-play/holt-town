// A scripted resize for the boot check: the element the game lives in changes size (a window being
// dragged, a phone being turned) and the canvas must follow: same aspect, backing store at the new
// size, the loop still presenting. Anything that did not follow is logged as an error, which fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --eval "$(cat scripts/checks/resize.js)"
(async () => {
  const h = window.__holtTown;
  const host = document.getElementById('stage');
  const out = { backend: h.backend, sizes: {} };
  const expect = (ok, what) => {
    if (!ok) console.error(`resize check: ${what}`);
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const canvas = () => document.getElementById('scene');
  const ratio = Math.min(window.devicePixelRatio || 1, 2);

  expect(canvas() && canvas().parentNode === host && host.firstElementChild === canvas(), 'the canvas is the first thing in the stage');
  expect(h.engine.attachment && h.engine.attachment.canvas === canvas(), 'and it is the one the engine presents to');
  expect(h.engine.isRunning, 'the loop is running');
  expect(canvas().getAttribute('aria-label') === 'Holt Town', 'the canvas is labelled');

  // A software WebGPU adapter can stop the page producing frames at all (no animation frames, no
  // resize observations) whatever the page does. The engine also listens for the window's resize
  // event, so there the check raises that event itself and steps a frame by hand.
  let ticks = 0;
  const tick = () => {
    ticks++;
    if (ticks < 1000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  for (let i = 0; i < 60 && ticks === 0; i++) await wait(100);
  out.pageDrawsFrames = ticks > 0;
  if (!out.pageDrawsFrames) console.warn('resize check: this page gets no animation frames; resizing through the window resize event instead');

  /** Give the stage a size in CSS pixels, wait, and say what the canvas and the engine made of it. */
  const resizeTo = async (name, w, h2, wantW, wantH) => {
    Object.assign(host.style, { right: 'auto', bottom: 'auto', width: `${w}px`, height: `${h2}px` });
    const before = h.frames();
    // Until the loop has drawn at the new size (a software renderer takes its time over a frame).
    if (out.pageDrawsFrames) {
      for (let i = 0; i < 80 && !(h.frames() > before && canvas().clientWidth === Math.max(w, 320)); i++) await wait(100);
    } else {
      window.dispatchEvent(new Event('resize'));
      h.step(1 / 60, true);
    }
    const c = canvas();
    const got = { css: [c.clientWidth, c.clientHeight], backing: [c.width, c.height], engine: [h.engine.width, h.engine.height], frames: h.frames() - before };
    out.sizes[name] = got;
    expect(c.width === wantW && c.height === wantH, `${name}: backing store ${c.width}x${c.height}, expected ${wantW}x${wantH}`);
    expect(h.engine.width === c.width && h.engine.height === c.height, `${name}: the engine renders ${h.engine.width}x${h.engine.height} into a ${c.width}x${c.height} canvas`);
    expect(Math.abs(c.width / c.height - c.clientWidth / c.clientHeight) < 0.01, `${name}: picture aspect ${c.width / c.height} in a box of aspect ${c.clientWidth / c.clientHeight}`);
    expect(c.width % 2 === 0 && c.height % 2 === 0, `${name}: odd backing size`);
    expect(got.frames > 0, `${name}: the loop stopped`);
  };
  const px = (n) => Math.round(n * ratio) & ~1;
  await resizeTo('wide', 700, 420, px(700), px(420));
  await resizeTo('odd', 641, 361, px(641), px(361));
  await resizeTo('turned', 360, 640, px(360), px(640)); // a phone turned upright
  // Larger than the cap on the long side: scaled down, same aspect.
  const k = Math.min(1, 1600 / (2400 * ratio));
  await resizeTo('huge', 2400, 900, Math.round(2400 * ratio * k) & ~1, Math.round(900 * ratio * k) & ~1);
  // Smaller than the least the game renders: the canvas keeps its minimum and is cropped by the stage.
  await resizeTo('tiny', 200, 150, px(320), px(240));

  // Back to filling the window.
  Object.assign(host.style, { right: '', bottom: '', width: '', height: '' });
  if (out.pageDrawsFrames) for (let i = 0; i < 80 && canvas().width !== (window.innerWidth * ratio & ~1); i++) await wait(100);
  else window.dispatchEvent(new Event('resize'));
  const c = canvas();
  out.sizes.window = { css: [c.clientWidth, c.clientHeight], backing: [c.width, c.height] };
  expect(c.clientWidth === window.innerWidth && c.clientHeight === window.innerHeight, 'fills the window again');
  expect(Math.abs(c.width / c.height - window.innerWidth / window.innerHeight) < 0.01, 'at the window\'s aspect');

  // The handle the other checks use: the loop can be stopped and frames stepped by hand.
  const frames = h.frames();
  h.stopLoop();
  await wait(100);
  expect(!h.engine.isRunning && h.frames() === frames, 'stopLoop stops the loop');
  h.step(1 / 60, true);
  expect(h.frames() === frames + 1, 'step advances one frame');
  return out;
})()
