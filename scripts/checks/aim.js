// A scripted check of aiming the slingshot: hold the aim button, put the crosshair on things, fire, and
// say where each pellet went. Anything that did not happen is logged as an error, which fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/aim.js)"
//
// `window.__aimShot = 'aim' | 'charge' | 'flight' | 'roof'` before it runs stops it on that picture (for `--shot`);
// `window.__aimFlightAt` is how far out (m) the pellet of the 'flight' picture is (20).
(() => {
  const h = window.__holtTown;
  h.stopLoop();
  const c = h.combat;
  const w = c.weapons;
  const out = {};
  const stopAt = window.__aimShot || '';
  const expect = (ok, what) => {
    if (!ok) console.error(`aim check: ${what}`);
  };
  const run = (n, each = null) => {
    for (let i = 0; i < n; i++) {
      h.step(1 / 60, false);
      if (each) each(i);
    }
  };
  const draw = () => h.step(1 / 60, true);
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const on = (id, cls) => document.getElementById(id).classList.contains(cls);
  /** Turn the view until the crosshair's ray passes through (x, y, z): as a player would, a few corrections. */
  const pointAt = (x, y, z) => {
    for (let k = 0; k < 12; k++) {
      const o = h.sight.origin;
      const d = Math.hypot(x - o[0], y - o[1], z - o[2]);
      h.cam.yaw = Math.atan2(x - o[0], z - o[2]);
      h.aim.pitch = Math.asin((y - o[1]) / d);
      run(1);
    }
  };
  /** How near the ray passes (x, y, z) (m). */
  const rayMiss = (x, y, z) => {
    const o = h.sight.origin;
    const d = h.sight.direction;
    const t = (x - o[0]) * d[0] + (y - o[1]) * d[1] + (z - o[2]) * d[2];
    return Math.hypot(o[0] + d[0] * t - x, o[1] + d[1] * t - y, o[2] + d[2] * t - z);
  };
  /**
   * Fire, and follow the pellet until it is gone: the nearest its path came to `p` (the path between
   * two frames is taken as straight, and run on one frame past the last, to where it struck), and its
   * highest point.
   */
  const shoot = (p, frames = 200, hold = 0) => {
    const shots = w.stats.shots;
    const pos = w.pellets.pool.positions;
    const vel = w.pellets.pool.velocities;
    let near = Infinity;
    let top = -Infinity;
    let flew = 0;
    let a = null;
    const span = (b) => {
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const f = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1)));
      near = Math.min(near, Math.hypot(a[0] + d[0] * f - p[0], a[1] + d[1] * f - p[1], a[2] + d[2] * f - p[2]));
    };
    // `hold` frames with the button down first (0: a tap).
    if (hold > 0) {
      h.holdAttack(true);
      run(hold);
      h.holdAttack(false);
    } else {
      h.attack();
    }
    run(frames, () => {
      if (w.stats.shots === shots) return;
      if (w.pellets.activeCount === 0) {
        if (a && a.v) span([a[0] + a.v[0] / 60, a[1] + a.v[1] / 60, a[2] + a.v[2] / 60]);
        a = null;
        return;
      }
      flew++;
      const b = [pos[0], pos[1], pos[2]];
      b.v = [vel[0], vel[1], vel[2]];
      if (a) span(b);
      a = b;
      top = Math.max(top, pos[1]);
    });
    return { fired: w.stats.shots - shots, near: +near.toFixed(3), top: +top.toFixed(2), frames: flew, charge: +c.stats.charge.toFixed(2) };
  };

  // With the fists the aim button does nothing.
  const dummy = c.list.find((t) => t.kind === 'dummy');
  h.placePlayer(dummy.x, dummy.z + 9);
  h.player.yaw = Math.PI;
  h.cam.yaw = Math.PI;
  run(3);
  h.holdAim(true);
  run(20);
  out.fists = { on: h.aim.on, crosshair: on('crosshair', 'on') };
  expect(!h.aim.on && !on('crosshair', 'on') && h.camera.fovDeg === 52, 'the aim button does nothing with the fists up');
  h.holdAim(false);

  // Take the slingshot. Not aiming, a click is still the quick shot that aims itself.
  const sling = w.pickups.find((p) => p.site && p.id === 'sling');
  h.placePlayer(sling.x + 0.4, sling.z);
  run(3);
  h.toggleMount();
  run(2);
  expect(w.held === 'sling', `picked up the slingshot (${w.held})`);
  expect(document.getElementById('btn-aim').hidden === false, 'the aim button is offered with the slingshot in hand');
  h.placePlayer(dummy.x, dummy.z + 9);
  h.player.yaw = Math.PI;
  h.cam.yaw = Math.PI;
  run(3);
  let landed = w.stats.landed;
  const hip = shoot([dummy.x, dummy.y + dummy.hitHeight, dummy.z], 90);
  out.hip = { ...hip, landed: w.stats.landed - landed, aimed: c.stats.aimed };
  expect(hip.fired === 1 && w.stats.landed === landed + 1 && c.stats.aimed === null && hip.charge === 0, `not aiming, a tap is the quick shot that finds the dummy (${JSON.stringify(out.hip)})`);
  // Held, the quick shot is drawn too: the ring shows without the crosshair, and it lands harder.
  run(30);
  h.holdAttack(true);
  run(36);
  const hipRing = on('charge', 'on') && !on('crosshair', 'on');
  h.holdAttack(false);
  landed = w.stats.landed;
  run(60);
  out.hipHeld = { ring: hipRing, charge: +c.stats.charge.toFixed(2), landed: w.stats.landed - landed, ringGone: !on('charge', 'on') };
  expect(hipRing && c.stats.charge > 0.5 && w.stats.landed === landed + 1 && out.hipHeld.ringGone, `not aiming, holding draws the quick shot (${JSON.stringify(out.hipHeld)})`);
  run(60);

  // Hold the aim button: the view goes over the shoulder within a quarter of a second, the crosshair shows.
  h.holdAim(true);
  run(15);
  const eye = h.sight.origin;
  const behind = (h.player.x - eye[0]) * Math.sin(h.cam.yaw) + (h.player.z - eye[2]) * Math.cos(h.cam.yaw);
  const right = (eye[0] - h.player.x) * -Math.cos(h.cam.yaw) + (eye[2] - h.player.z) * Math.sin(h.cam.yaw);
  out.enter = { on: h.aim.on, blend: h.aim.blend, fov: h.camera.fovDeg, behind: +behind.toFixed(2), right: +right.toFixed(2), crosshair: on('crosshair', 'on') };
  expect(h.aim.on && h.aim.blend === 1 && on('crosshair', 'on'), `holding the button aims (${JSON.stringify(out.enter)})`);
  expect(h.camera.fovDeg < 45 && behind > 1.5 && behind < 3.5 && right > 0.4, `the camera is close behind the right shoulder with a narrower view (${JSON.stringify(out.enter)})`);

  // The mouse looks up and down freely, and the hero turns with the view.
  h.look(0, -400);
  run(10);
  const up = h.sight.direction[1];
  h.look(0, 900);
  run(10);
  const down = h.sight.direction[1];
  h.look(-300, -500);
  run(20);
  out.look = { up: +up.toFixed(2), down: +down.toFixed(2), turned: +(h.player.yaw - h.cam.yaw).toFixed(3) };
  expect(up > 0.5 && down < -0.5, `the view looks well up and well down (${up}, ${down})`);
  expect(Math.abs(out.look.turned) < 0.01, `the hero faces where the camera looks (${out.look.turned})`);

  // Walking while aiming is slow and strafes: the body goes sideways and keeps facing the view.
  h.cam.yaw = Math.PI;
  h.aim.pitch = 0;
  run(10);
  const from = [h.player.x, h.player.z];
  key('keydown', 'KeyD');
  let pace = 0;
  run(60, () => (pace = Math.max(pace, h.player.speed)));
  key('keyup', 'KeyD');
  run(5);
  const side = (h.player.x - from[0]) * -Math.cos(h.cam.yaw) + (h.player.z - from[1]) * Math.sin(h.cam.yaw);
  out.strafe = { side: +side.toFixed(2), pace: +pace.toFixed(2), turned: +(h.player.yaw - h.cam.yaw).toFixed(3) };
  expect(side > 1 && pace < 3 && Math.abs(out.strafe.turned) < 0.01, `D strafes right at a slow walk, still facing ahead (${JSON.stringify(out.strafe)})`);

  // The crosshair on the dummy: the mark says so, and the pellet strikes it.
  // Somewhere 11 m from it with nothing else on the line.
  const chest = [dummy.x, dummy.y + dummy.hitHeight, dummy.z];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const px = dummy.x + Math.sin(a) * 11;
    const pz = dummy.z + Math.cos(a) * 11;
    // (and nothing standing by the hero: the pellet leaves from the hand, a step to the side of the crosshair's ray)
    if (h.collision.blocked(px, pz, 0.8) || c.list.some((t) => t.live && Math.hypot(t.x - px, t.z - pz) < 4)) continue;
    h.placePlayer(px, pz);
    h.cam.yaw = a + Math.PI;
    h.aim.pitch = 0;
    run(8);
    pointAt(...chest);
    if (c.aimed.kind === 'target' && c.list[c.aimed.index] === dummy) break;
  }
  out.dummy = { miss: +rayMiss(...chest).toFixed(3), on: c.aimed.kind, mark: on('crosshair', 'hit'), range: +c.aimed.distance.toFixed(1), blocked: c.blocked };
  expect(c.aimed.kind === 'target' && c.list[c.aimed.index] === dummy && on('crosshair', 'hit') && !c.blocked && !on('crosshair', 'blocked'), `the crosshair is on the dummy, the way to it clear (${JSON.stringify(out.dummy)})`);

  // Hold the button: the sling is drawn, the ring by the crosshair closes, and nothing leaves until it is let go.
  const shots0 = w.stats.shots;
  const ring = () => +getComputedStyle(document.getElementById('charge')).getPropertyValue('--c');
  h.holdAttack(true);
  run(4);
  const early = { on: on('charge', 'on'), c: ring() };
  run(16); // a third of a second in all: about half drawn
  const half = { on: on('charge', 'on'), c: ring(), charge: +c.charge.toFixed(2) };
  if (stopAt === 'charge') {
    draw();
    return { ...out, half };
  }
  run(50);
  const full = { c: ring(), full: on('charge', 'full'), fired: w.stats.shots - shots0 };
  // Let go of the aim button with the sling drawn: it is let down, and the attack button coming up looses nothing.
  h.holdAim(false);
  run(3);
  h.holdAttack(false);
  run(20);
  out.draw = { early, half, full, cancelled: w.stats.shots - shots0, ring: on('charge', 'on') };
  expect(early.on && early.c === 0 && half.c > 0.3 && half.c < 0.75 && full.c === 1 && full.full && full.fired === 0, `holding the button draws the sling: the ring closes in under a second (${JSON.stringify(out.draw)})`);
  expect(w.stats.shots === shots0 && !on('charge', 'on'), `letting go of the aim lets the sling down without a shot (${JSON.stringify(out.draw)})`);
  h.holdAim(true);
  run(15);
  pointAt(...chest);
  if (stopAt === 'aim') {
    draw();
    return out;
  }
  landed = w.stats.landed;
  let rock = 0;
  h.attack();
  let marked = false;
  let flew = 0;
  run(120, () => {
    rock = Math.max(rock, dummy.reaction.totalDeflectionRad);
    marked = marked || on('hitmark', 'show');
    if (w.pellets.activeCount > 0) flew++;
  });
  Object.assign(out.dummy, { landed: w.stats.landed - landed, rocked: +rock.toFixed(2), aimed: c.stats.aimed, marked, frames: flew });
  expect(w.stats.landed === landed + 1 && rock > 0.03 && c.stats.aimed === 'target', `the aimed pellet strikes the dummy (${JSON.stringify(out.dummy)})`);
  expect(marked && flew < 25, `it gets there in a third of a second, and the hit is marked by the crosshair (${JSON.stringify(out.dummy)})`);
  // Fully drawn it lands harder than tapped.
  run(60);
  rock = 0;
  h.holdAttack(true);
  run(60);
  h.holdAttack(false);
  run(120, () => (rock = Math.max(rock, dummy.reaction.totalDeflectionRad)));
  out.dummy.rockedFull = +rock.toFixed(2);
  expect(c.stats.charge === 1 && rock > out.dummy.rocked * 1.2, `a full draw rocks the dummy harder than a tap (${JSON.stringify(out.dummy)})`);

  // Bare ground to one side of it, 7 to 14 m off: the pellet comes down on the mark, not on the nearest target.
  const yaw0 = h.cam.yaw;
  // (With nothing standing between the hand and it either: the game says so itself, see `blocked`.)
  const bare = (lo, hi) => c.aimed.kind === 'ground' && c.aimed.distance >= lo && c.aimed.distance <= hi && !c.blocked;
  const findGround = (lo, hi, pitches) => {
    for (const off of [0.35, -0.35, 0.5, -0.5, 0.7, -0.7, 1, -1, 1.5, -1.5, 2.2, -2.2, 3]) {
      for (const pitch of pitches) {
        h.cam.yaw = yaw0 + off;
        h.aim.pitch = pitch;
        run(20); // the hero turns to face it, the view is still
        if (bare(lo, hi)) return true;
      }
    }
    return false;
  };
  expect(findGround(7, 14, [-0.2, -0.26, -0.15]), 'found bare ground 7 to 14 m off');
  let mark = [...c.aimed.point];
  landed = w.stats.landed;
  const ground = shoot(mark);
  out.ground = { on: c.stats.aimed, range: +c.aimed.distance.toFixed(1), ...ground, landed: w.stats.landed - landed };
  expect(c.stats.aimed === 'ground' && ground.fired === 1 && ground.near < 0.06 && w.stats.landed === landed, `a tapped pellet aimed at the ground strikes the mark (${JSON.stringify(out.ground)})`);
  // At the end of a tap's flat flight (18 m) it still strikes the mark.
  // (From the open ground by the spawn: the dojo yard has no clear 16 m.)
  h.placePlayer(-7, 15);
  run(90); // the camera takes a moment to catch up over that distance
  if (findGround(16, 19.5, [-0.112, -0.122, -0.105])) {
    mark = [...c.aimed.point];
    const far = shoot(mark);
    out.far = { on: c.stats.aimed, range: +c.aimed.distance.toFixed(1), ...far };
    expect(c.stats.aimed === 'ground' && far.near < 0.06, `a tapped pellet aimed at ground 16 to 19 m off strikes the mark (${JSON.stringify(out.far)})`);
  } else {
    expect(false, 'found bare ground 16 to 19 m off');
  }
  // Nothing on the crosshair: the shot is meant for the point 30 m along its ray. Fully drawn, the pellet
  // passes through that point, and on its way is never more than a hand's width off the straight line to it.
  const clearRay = () => {
    const o = h.sight.origin;
    const d = h.sight.direction;
    if (c.aimed.kind !== 'none') return false;
    for (let t = 3; t <= 34; t += 0.5) {
      const x = o[0] + d[0] * t;
      const y = o[1] + d[1] * t;
      const z = o[2] + d[2] * t;
      if (h.collision.colliders.some((k) => (k.deck ?? k.top ?? Infinity) > y - 0.5 && Math.hypot(k.x - x, k.z - z) < Math.hypot(k.hx ?? k.r, k.hz ?? k.r) + 0.5)) return false;
      if (c.list.some((t2) => t2.live && Math.hypot(t2.x - x, t2.z - z) < t2.r + 0.6 && Math.abs(t2.y + (t2.hitHeight ?? 0.5) - y) < t2.r + 0.6)) return false;
    }
    return true;
  };
  let open = false;
  for (let k = 0; k < 24 && !open; k++) {
    h.cam.yaw = (k / 24) * Math.PI * 2;
    h.aim.pitch = 0.12;
    run(20);
    open = clearRay();
  }
  expect(open, 'found 34 m of open air to shoot along');
  if (open) {
    const point = [...c.aimed.point];
    const o = [...h.sight.origin];
    const pos = w.pellets.pool.positions;
    if (stopAt === 'flight') {
      // The picture: fully drawn, the pellet 20 m out on its way to the point the crosshair is on.
      h.holdAttack(true);
      run(60);
      h.holdAttack(false);
      const shots = w.stats.shots;
      for (let i = 0; i < 60 && !(w.stats.shots > shots && Math.hypot(pos[0] - h.player.x, pos[2] - h.player.z) > (window.__aimFlightAt || 20)); i++) run(1);
      draw();
      // Where it is on the screen, as a fraction of the view from its centre: the crosshair is (0, 0).
      const d = h.sight.direction;
      const t = (pos[0] - o[0]) * d[0] + (pos[1] - o[1]) * d[1] + (pos[2] - o[2]) * d[2];
      const off = Math.hypot(o[0] + d[0] * t - pos[0], o[1] + d[1] * t - pos[1], o[2] + d[2] * t - pos[2]);
      return { ...out, pellet: [pos[0], pos[1], pos[2]].map((v) => +v.toFixed(2)), along: +t.toFixed(1), offRay: +off.toFixed(3) };
    }
    // How far the pellet strays from the straight line from where it left to the point, on the way there.
    let start = null;
    let stray = 0;
    const shots = w.stats.shots;
    h.holdAttack(true);
    run(60);
    h.holdAttack(false);
    let near = Infinity;
    let prev = null;
    run(60, () => {
      if (w.stats.shots === shots || w.pellets.activeCount === 0) return;
      const p = [pos[0], pos[1], pos[2]];
      if (!start) start = [p[0] - w.pellets.pool.velocities[0] / 60, p[1] - w.pellets.pool.velocities[1] / 60, p[2] - w.pellets.pool.velocities[2] / 60];
      const line = [point[0] - start[0], point[1] - start[1], point[2] - start[2]];
      const len = Math.hypot(...line);
      const f = ((p[0] - start[0]) * line[0] + (p[1] - start[1]) * line[1] + (p[2] - start[2]) * line[2]) / (len * len);
      if (f <= 1) stray = Math.max(stray, Math.hypot(start[0] + line[0] * f - p[0], start[1] + line[1] * f - p[1], start[2] + line[2] * f - p[2]));
      if (prev) {
        const s = [p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]];
        const g = Math.max(0, Math.min(1, ((point[0] - prev[0]) * s[0] + (point[1] - prev[1]) * s[1] + (point[2] - prev[2]) * s[2]) / (s[0] * s[0] + s[1] * s[1] + s[2] * s[2])));
        near = Math.min(near, Math.hypot(prev[0] + s[0] * g - point[0], prev[1] + s[1] * g - point[1], prev[2] + s[2] * g - point[2]));
      }
      prev = p;
    });
    out.air = { range: +Math.hypot(point[0] - h.player.x, point[2] - h.player.z).toFixed(1), charge: c.stats.charge, near: +near.toFixed(3), stray: +stray.toFixed(3) };
    expect(c.stats.charge === 1 && near < 0.05 && stray < 0.1, `fully drawn, the pellet flies the straight line to the point 30 m along the crosshair (${JSON.stringify(out.air)})`);
    run(200);
  }

  // Up: the top edge of the nearest tall building in reach. The pellet climbs to where the crosshair was.
  const roofs = h.collision.colliders
    .filter((k) => k.kind === 'box' && (k.deck ?? k.top) > 4 && (k.deck ?? k.top) < 8)
    .map((k) => ({ k, d: Math.hypot(k.x - h.player.x, k.z - h.player.z) }))
    .filter((r) => r.d > 6 && r.d < 60)
    .sort((a, b) => a.d - b.d);
  let roof = null;
  for (const { k } of roofs) {
    // Stand 9 m out from one of its faces, on open ground, and look at a point just below the top of that face.
    const sin = Math.sin(k.yaw || 0);
    const cos = Math.cos(k.yaw || 0);
    for (const [nx, nz, half] of [[cos, -sin, k.hx], [-cos, sin, k.hx], [sin, cos, k.hz], [-sin, -cos, k.hz]]) {
      const px = k.x + nx * (half + 9);
      const pz = k.z + nz * (half + 9);
      let clear = !h.collision.blocked(px, pz, 0.6);
      for (let d = 1; clear && d < 9; d += 0.5) clear = !h.collision.blocked(k.x + nx * (half + d), k.z + nz * (half + d), 0.3);
      if (!clear) continue;
      roof = { k, px, pz, at: [k.x + nx * (half - 0.05), (k.deck ?? k.top) - 0.4, k.z + nz * (half - 0.05)] };
      break;
    }
    if (roof) break;
  }
  expect(roof, 'found a wall 4 to 8 m high with open ground in front of it');
  if (roof) {
    h.placePlayer(roof.px, roof.pz);
    h.cam.yaw = Math.atan2(roof.k.x - roof.px, roof.k.z - roof.pz);
    h.aim.pitch = 0.3;
    run(10);
    pointAt(...roof.at);
    const high = [...c.aimed.point];
    if (stopAt === 'roof') {
      h.attack();
      const shots = w.stats.shots;
      for (let i = 0; i < 80 && !(w.stats.shots > shots && w.pellets.pool.positions[1] > h.player.y + 0.6 * (high[1] - h.player.y)); i++) run(1);
      draw();
      return { ...out, roof: { piece: roof.k.piece, high } };
    }
    const shot = shoot(high);
    out.roof = { piece: String(roof.k.piece || ''), on: c.stats.aimed, height: +(high[1] - h.player.y).toFixed(2), pitch: +h.aim.pitch.toFixed(2), ...shot };
    expect(c.stats.aimed === 'solid' && high[1] - h.player.y > 3 && shot.near < 0.4, `a pellet aimed up at a wall top gets there (${JSON.stringify(out.roof)})`);

    // The open sky above it: nothing on the ray, and the pellet leaves along the crosshair, upward.
    h.aim.pitch = 1.0;
    run(5);
    const sky = shoot([0, 0, 0], 260);
    out.sky = { on: c.stats.aimed, top: +(sky.top - h.player.y).toFixed(2), gone: w.pellets.activeCount === 0 };
    expect(c.stats.aimed === 'none' && sky.top - h.player.y > 5 && out.sky.gone, `a shot at the sky goes up and comes down (${JSON.stringify(out.sky)})`);
  }

  // Let go: the walking view comes back, the crosshair goes.
  h.holdAim(false);
  run(20);
  out.leave = { on: h.aim.on, blend: h.aim.blend, fov: h.camera.fovDeg, crosshair: on('crosshair', 'on') };
  expect(!h.aim.on && h.aim.blend === 0 && h.camera.fovDeg === 52 && !on('crosshair', 'on'), `letting go leaves the aim (${JSON.stringify(out.leave)})`);

  // The same through the mouse's own events, with the pointer taken as captured (a headless page cannot
  // capture it): right button down aims, left button with it still down fires, no menu opens, right up leaves.
  const stage = document.getElementById('stage');
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => stage });
  const mouse = (type, button, extra = {}) => {
    const e = new MouseEvent(type, { button, bubbles: true, cancelable: true, ...extra });
    document.dispatchEvent(e);
    return e;
  };
  mouse('mousedown', 2);
  run(15);
  const rightAims = h.aim.on;
  const pitch0 = h.aim.pitch;
  mouse('mousemove', 0, { movementX: 0, movementY: -120 });
  run(2);
  const menu = new MouseEvent('contextmenu', { button: 2, bubbles: true, cancelable: true });
  stage.dispatchEvent(menu);
  const shotsBefore = w.stats.shots;
  mouse('mousedown', 0);
  run(40);
  const heldBack = w.stats.shots === shotsBefore && on('charge', 'on');
  mouse('mouseup', 0);
  run(3);
  const stillAiming = h.aim.on;
  mouse('mouseup', 2);
  run(15);
  delete document.pointerLockElement;
  out.mouse = { rightAims, lookedUp: h.aim.pitch > pitch0, menuStopped: menu.defaultPrevented, heldBack, fired: w.stats.shots - shotsBefore, charge: +c.stats.charge.toFixed(2), aimed: c.stats.aimed, stillAiming, left: !h.aim.on };
  expect(rightAims && out.mouse.lookedUp && menu.defaultPrevented && heldBack && out.mouse.fired === 1 && c.stats.charge > 0.7 && c.stats.aimed !== null && stillAiming && !h.aim.on, `the right button aims; the left draws while it is held and fires when let go (${JSON.stringify(out.mouse)})`);
  // The J key the same: down draws, up looses; a quick press is a tap.
  run(60);
  const keyShots = w.stats.shots;
  key('keydown', 'KeyJ');
  run(30);
  const keyHeld = w.stats.shots === keyShots && on('charge', 'on');
  key('keyup', 'KeyJ');
  run(3);
  const keyCharge = c.stats.charge;
  run(40);
  key('keydown', 'KeyJ');
  run(2);
  key('keyup', 'KeyJ');
  run(3);
  out.keyJ = { held: keyHeld, charge: +keyCharge.toFixed(2), fired: w.stats.shots - keyShots, tap: c.stats.charge };
  expect(keyHeld && keyCharge > 0.4 && w.stats.shots === keyShots + 2 && c.stats.charge === 0, `J draws while held and looses when let go; a quick press is a tap (${JSON.stringify(out.keyJ)})`);
  run(120);

  // The touch button holds it too, and it is not there without a ranged weapon.
  const aimBtn = document.getElementById('btn-aim');
  const press = (type) => aimBtn.dispatchEvent(new PointerEvent(type, { pointerId: 7, bubbles: true, clientX: 10, clientY: 10 }));
  press('pointerdown');
  run(15);
  const held = h.aim.on;
  const yaw = h.cam.yaw;
  aimBtn.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, bubbles: true, clientX: 60, clientY: 10 }));
  run(2);
  const dragged = h.cam.yaw !== yaw;
  // With it held, the 打 button draws under another finger and looses when that is lifted.
  const hitBtn = document.getElementById('btn-attack');
  const tap = (type) => hitBtn.dispatchEvent(new PointerEvent(type, { pointerId: 9, bubbles: true, clientX: 20, clientY: 20 }));
  const touchShots = w.stats.shots;
  tap('pointerdown');
  run(30);
  const touchHeld = w.stats.shots === touchShots && on('charge', 'on');
  tap('pointerup');
  run(3);
  const touchFired = w.stats.shots - touchShots;
  const touchCharge = c.stats.charge;
  // Drawn again, and the 瞄 thumb lifted first: let down, no shot.
  run(40);
  tap('pointerdown');
  run(20);
  press('pointerup');
  run(15);
  tap('pointerup');
  run(5);
  out.touchShot = { held: touchHeld, fired: touchFired, charge: +touchCharge.toFixed(2), afterCancel: w.stats.shots - touchShots };
  expect(touchHeld && touchFired === 1 && touchCharge > 0.4 && w.stats.shots === touchShots + 1, `the 打 button draws while held and looses when lifted; lifting 瞄 first lets it down (${JSON.stringify(out.touchShot)})`);
  c.select(0);
  run(3);
  out.touch = { held, dragged, released: !h.aim.on, hiddenWithFists: aimBtn.hidden };
  expect(held && dragged && !h.aim.on && aimBtn.hidden, `the 瞄 button aims while held, turns the view when dragged, and goes with the weapon (${JSON.stringify(out.touch)})`);

  // In a vehicle the button does nothing, slingshot or not.
  c.select(1);
  h.placePlayer(h.bike.state.x + 0.8, h.bike.state.z);
  run(2);
  h.toggleMount();
  h.holdAim(true);
  run(20);
  out.bike = { mode: h.mount.mode, on: h.aim.on, button: aimBtn.hidden };
  expect(h.mount.mode === 'bike' && !h.aim.on && aimBtn.hidden && !on('crosshair', 'on'), `no aiming from the saddle (${JSON.stringify(out.bike)})`);
  h.holdAim(false);
  run(40);
  h.toggleMount();
  run(90);
  expect(h.mount.mode === 'foot', 'off the bicycle again');
  out.backend = h.backend;
  return out;
})()
