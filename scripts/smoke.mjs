#!/usr/bin/env node
// Boot smoke check (no dependencies): serves the folder, loads it in headless Chromium over the
// DevTools protocol, and fails on any console error or uncaught exception in the first seconds.
// Then it gets into a car, drives it flat out into a building and fails unless the car is damaged,
// has shed parts as debris and still drives; then it drives the same car through the row of cones and
// into a pedestrian and fails unless the cones were knocked away and the pedestrian was thrown and is
// back on their feet (`--no-crash` skips both).
//
//   node scripts/smoke.mjs --chrome /path/to/chrome [--query "?backend=webgl2"] [--seconds 8] [--shot out.png] [--no-crash] [--flag <chrome-flag>]...
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const chrome = arg('chrome', 'chromium');
const query = arg('query', '');
const seconds = Number(arg('seconds', '8'));
const evalExpr = arg('eval', '');
const shot = arg('shot', '');
const extraFlags = args.filter((a, i) => args[i - 1] === '--flag');
const crashCheck = !args.includes('--no-crash');

// Runs in the page: put a car in front of the pagoda, get in the way a player does, hold W.
const CRASH = `(async () => {
  const h = window.__holtTown;
  if (!h || !h.wrecks) return { error: 'the game did not start' };
  h.stopLoop();
  // The car that is parked by the pagoda: no other parked car stands on the way from there.
  const car = h.cars.find((c) => c.id === 'car-pagoda') || h.cars[0];
  const wall = h.collision.colliders.find((c) => c.piece && String(c.piece).startsWith('pagoda:0'));
  if (!wall) return { error: 'no pagoda to drive into' };
  car.state.x = wall.x - 24;
  car.state.z = wall.z;
  car.state.yawRad = Math.PI / 2;
  h.placePlayer(car.state.x, car.state.z + 2.6);
  h.step(1 / 60, false);
  h.toggleMount();
  if (h.mount.mode !== 'car') return { error: 'could not get into the car' };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  let topSpeed = 0;
  let frames = 0;
  key('keydown', 'KeyW');
  for (; frames < 600 && car.damage.stage === 0; frames++) {
    h.step(1 / 60, false);
    topSpeed = Math.max(topSpeed, car.state.forwardSpeed);
  }
  key('keyup', 'KeyW');
  const counts = h.wrecks.counts();
  for (let i = 0; i < 20; i++) h.step(1 / 60, frames % 2 === 0);
  return {
    stage: car.damage.stage,
    damage: Number(car.damage.damage.toFixed(3)),
    topSpeedKmh: Math.round(topSpeed * 3.6),
    seconds: Number((frames / 60).toFixed(2)),
    debris: counts.live,
    puffs: counts.puffs,
    speedo: document.getElementById('speedo-state').textContent,
  };
})()`;

// Runs in the page after CRASH, in the car that is still being driven.
const KNOCK = `(async () => {
  const h = window.__holtTown;
  if (!h || !h.knocks || h.mount.mode !== 'car') return { error: 'no car to knock things over with' };
  const car = h.cars.find((c) => c.id === h.mount.id);
  const put = (x, z, yaw, v) => {
    const s = car.state;
    s.x = x; s.z = z; s.yawRad = yaw;
    s.vx = Math.sin(yaw) * v; s.vz = Math.cos(yaw) * v; s.forwardSpeed = v;
    s.yawRateRadPerSec = 0; s.lateralSlipSpeed = 0;
  };
  const cones = h.knocks.props.props.filter((p) => p.spec.kind === 'cone').slice(0, 5);
  put(cones[0].home[0] - 0.15, cones[0].home[2] - 12, 0, 10);
  let awake = 0;
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) {
    h.step(1 / 60, false);
    awake = Math.max(awake, h.knocks.counts().awake);
  }
  const stepMs = (performance.now() - t0) / 200;
  const moved = cones.filter((p) => Math.hypot(p.body.position[0] - p.home[0], p.body.position[2] - p.home[2]) > 1).length;
  // Someone on the market square with nothing standing in the 9 m the car takes to reach them.
  const clearRun = (x) => {
    const p = x.chibi.root.transform.position;
    for (let d = 0; d <= 10; d += 1) if (h.collision.blocked(p[0] - d, p[2], 1.3)) return false;
    return true;
  };
  const onSquare = h.knocks.walkers.filter((x) => x.knock.phase === 'up' && x.agent.walkwayId === 'market');
  const w = onSquare.find(clearRun) || onSquare[0];
  const at = w.chibi.root.transform.position;
  put(at[0] - 9, at[2], Math.PI / 2, 10);
  const phases = [];
  for (let i = 0; i < 900 && !(phases.length > 1 && w.knock.phase === 'up'); i++) {
    h.step(1 / 60, i % 30 === 0);
    if (phases[phases.length - 1] !== w.knock.phase) phases.push(w.knock.phase);
    if (phases.length > 1 && Math.abs(car.state.forwardSpeed) > 0.1) put(car.state.x, car.state.z, car.state.yawRad, 0);
  }
  return { cones: moved, awake, stepMs: Number(stepMs.toFixed(2)), pedestrian: phases.join('>') };
})()`;

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.glb': 'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, rel === '/' ? 'index.html' : rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/index.html${query}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-profile-'));
const browser = spawn(chrome, [
  '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=960,540', ...extraFlags, 'about:blank',
]);
const wsUrl = await new Promise((resolve, reject) => {
  let buf = '';
  browser.stderr.on('data', (chunk) => {
    buf += chunk;
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
    if (m) resolve(m[1]);
  });
  browser.on('exit', () => reject(new Error('browser exited early')));
  setTimeout(() => reject(new Error('no DevTools endpoint')), 20000);
});

const ws = new WebSocket(wsUrl);
await new Promise((resolve) => ws.addEventListener('open', resolve));
let nextId = 1;
const pending = new Map();
const events = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result || msg.error);
    pending.delete(msg.id);
  } else if (msg.method) events.push(msg);
});
const send = (method, params = {}, sessionId) =>
  new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Runtime.enable', {}, sessionId);
await send('Log.enable', {}, sessionId);
await send('Page.enable', {}, sessionId);
await send('Page.navigate', { url }, sessionId);
await new Promise((resolve) => setTimeout(resolve, seconds * 1000));

let evalResult = null;
if (evalExpr) {
  evalResult = await send('Runtime.evaluate', { expression: evalExpr, returnByValue: true, awaitPromise: true }, sessionId);
}
if (shot) {
  const png = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
  if (png.data) fs.writeFileSync(shot, Buffer.from(png.data, 'base64'));
}
let crash = null;
if (crashCheck) {
  const res = await send('Runtime.evaluate', { expression: CRASH, returnByValue: true, awaitPromise: true }, sessionId);
  const ex = res.exceptionDetails;
  crash = ex ? { error: (ex.exception && ex.exception.description) || ex.text } : (res.result && res.result.value) || { error: 'no result' };
}
let knock = null;
if (crashCheck) {
  const res = await send('Runtime.evaluate', { expression: KNOCK, returnByValue: true, awaitPromise: true }, sessionId);
  const ex = res.exceptionDetails;
  knock = ex ? { error: (ex.exception && ex.exception.description) || ex.text } : (res.result && res.result.value) || { error: 'no result' };
}
const state = await send(
  'Runtime.evaluate',
  { expression: 'JSON.stringify(window.__holtTown ? { backend: window.__holtTown.backend, frames: window.__holtTown.frames(), reason: window.__holtTown.fallbackReason } : null)', returnByValue: true },
  sessionId,
);

let errors = 0;
for (const e of events) {
  if (e.method === 'Runtime.consoleAPICalled') {
    const text = e.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
    if (e.params.type === 'error') errors++;
    console.log(`[console.${e.params.type}] ${text.slice(0, 600)}`);
  } else if (e.method === 'Runtime.exceptionThrown') {
    errors++;
    const d = e.params.exceptionDetails;
    console.log(`[uncaught] ${(d.exception && d.exception.description) || d.text}`.slice(0, 900));
  } else if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') {
    errors++;
    console.log(`[log.error] ${e.params.entry.text} ${e.params.entry.url || ''}`);
  }
}
console.log(`state: ${state.result ? state.result.value : 'n/a'}`);
if (evalResult) {
  const ex = evalResult.exceptionDetails;
  console.log(`eval: ${ex ? `threw ${(ex.exception && ex.exception.description) || ex.text}` : JSON.stringify(evalResult.result ? evalResult.result.value : evalResult)}`);
}
let crashed = true;
if (crashCheck) {
  crashed = !crash.error && crash.stage >= 1 && crash.debris >= 1 && crash.topSpeedKmh >= 30;
  console.log(`crash: ${JSON.stringify(crash)}${crashed ? '' : ' <- expected a damaged car, debris and a real run-up'}`);
}
let knocked = true;
if (crashCheck) {
  knocked = !knock.error && knock.cones >= 3 && knock.pedestrian === 'up>flying>lying>rising>up';
  console.log(`knock: ${JSON.stringify(knock)}${knocked ? '' : ' <- expected scattered cones and a pedestrian thrown and back up'}`);
}
const ok = errors === 0 && crashed && knocked && state.result && state.result.value !== 'null';
console.log(ok ? 'SMOKE OK' : `SMOKE FAILED (${errors} errors)`);

ws.close();
browser.kill();
server.close();
setTimeout(() => {
  fs.rmSync(profile, { recursive: true, force: true });
  process.exit(ok ? 0 : 1);
}, 300);
