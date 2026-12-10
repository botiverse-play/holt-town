#!/usr/bin/env node
// Boot smoke check (no dependencies): serves the folder, loads it in headless Chromium over the
// DevTools protocol, and fails on any console error or uncaught exception in the first seconds.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome [--query "?backend=webgl2"] [--seconds 8] [--shot out.png] [--flag <chrome-flag>]...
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
console.log(errors === 0 && state.result && state.result.value !== 'null' ? 'SMOKE OK' : `SMOKE FAILED (${errors} errors)`);

ws.close();
browser.kill();
server.close();
setTimeout(() => {
  fs.rmSync(profile, { recursive: true, force: true });
  process.exit(errors === 0 && state.result && state.result.value !== 'null' ? 0 : 1);
}, 300);
