// A scripted drive for the boot check: the street traffic is made of the same cars as the parked ones.
// Watch a traffic car roll and steer; drive a parked car into one and see it dented and shoved off its
// lane, then driven back by its driver; take another one over with the mount key, drive it, leave it,
// jump onto its roof, and see a replacement join the traffic. Before that, with the slingshot: the
// crosshair's ray and the pellet both stop at a traffic car, as at a parked one. Anything that did
// not happen is logged as an error, which fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/traffic.js)"
//
// `window.__trafficShot = 'street' | 'crash' | 'drive'` before it runs stops it on that picture (for `--shot`).
(() => {
  const h = window.__holtTown;
  h.stopLoop();
  const t = h.ambient.traffic;
  const out = {};
  const stopAt = window.__trafficShot || '';
  const expect = (ok, what) => {
    if (!ok) console.error(`traffic check: ${what}`);
  };
  /** Stand `d` metres from (x, z), off toward (sx, sz), looking at it, and draw a frame. */
  const picture = (x, z, sx, sz, d) => {
    const n = Math.hypot(sx, sz) || 1;
    h.placePlayer(x + (sx / n) * d, z + (sz / n) * d);
    h.cam.yaw = Math.atan2(x - h.player.x, z - h.player.z);
    h.player.yaw = h.cam.yaw;
    h.step(1 / 60, false);
    h.step(1 / 60, true);
    return JSON.stringify(out);
  };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const run = (n, each = null) => {
    for (let i = 0; i < n; i++) {
      h.step(1 / 60, false);
      if (each && each(i) === false) return i;
    }
    return n;
  };
  const put = (car, x, z, yaw, v) => {
    const s = car.state;
    s.x = x; s.z = z; s.yawRad = yaw;
    s.vx = Math.sin(yaw) * v; s.vz = Math.cos(yaw) * v; s.forwardSpeed = v;
    s.yawRateRadPerSec = 0; s.lateralSlipSpeed = 0;
  };
  const dented = (car) => {
    let n = 0;
    for (let i = 0; i < car.lower.vertices.length; i++) if (Math.abs(car.lower.vertices[i] - car.lowerRest[i]) > 1e-4) n++;
    return n;
  };
  const lanes = [...t.route.lanes];
  const offLane = (car) => {
    let best = Infinity;
    for (const lane of lanes) {
      for (let i = 0; i + 1 < lane.points.length; i++) {
        const [ax, az] = lane.points[i];
        const [bx, bz] = lane.points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const u = Math.max(0, Math.min(1, ((car.state.x - ax) * dx + (car.state.z - az) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(car.state.x - ax - dx * u, car.state.z - az - dz * u));
      }
    }
    return best;
  };

  // --- one kind of car --------------------------------------------------------------------------
  run(30);
  out.fleet = t.fleet.map((c) => `${c.spec.style}${c.spec.roof ? `+${c.spec.roof}` : ''}`);
  expect(t.fleet.length === 6 && t.fleet.every((c) => h.cars.includes(c)), 'six traffic cars, all in the town\'s list of cars');
  expect(t.fleet.every((c) => c.wheels.length === 4 && c.parts.bumperF && c.parts.glass && c.damage), 'each has wheels, parts to lose and a damage state');

  // --- rolling and steering ---------------------------------------------------------------------
  const seen = t.fleet.map((c) => ({ c, spin: c.state.wheelSpinRad, x: c.state.x, z: c.state.z, gone: 0, steer: 0 }));
  run(60 * 20, () => {
    for (const s of seen) {
      s.gone += Math.hypot(s.c.state.x - s.x, s.c.state.z - s.z);
      s.x = s.c.state.x;
      s.z = s.c.state.z;
      s.steer = Math.max(s.steer, Math.abs(s.c.state.steerAngleRad));
    }
  });
  const rolled = seen.map((s) => (s.c.state.wheelSpinRad - s.spin) * 0.36);
  out.rolling = { went: seen.map((s) => Math.round(s.gone)), rolled: rolled.map(Math.round), mostLock: +Math.max(...seen.map((s) => s.steer)).toFixed(2) };
  expect(seen.every((s, i) => s.gone > 20 && Math.abs(rolled[i] - s.gone) < s.gone * 0.04), 'every car\'s wheels rolled as far as it went');
  expect(seen.filter((s) => s.steer > 0.25).length >= 3, 'front wheels steered into the bends');
  expect(t.fleet.every((c) => offLane(c) < 0.7), 'everyone on a lane');

  if (stopAt === 'street') {
    // By the junction, with whoever is coming along the cross street.
    const coming = () => t.fleet.find((c) => c.lane && c.ai.agent.laneId === 'east-loop' && c.ai.agent.distanceOnLane > 9 && c.ai.agent.distanceOnLane < 12);
    run(60 * 120, () => !coming());
    const c = coming() || t.fleet[0];
    return picture(c.state.x, c.state.z, 0.75, 1, 6.5);
  }

  // --- a traffic car stops a pellet, and the crosshair's ray ---------------------------------------
  {
    const c = h.combat;
    const w = c.weapons;
    const sling = w.pickups.find((x) => x.site && x.id === 'sling');
    h.placePlayer(sling.x + 0.4, sling.z);
    run(3);
    h.toggleMount();
    run(2);
    expect(w.held === 'sling', `picked up the slingshot (${w.held})`);
    const pointAt = (x, y, z) => {
      for (let k = 0; k < 12; k++) {
        const o = h.sight.origin;
        h.cam.yaw = Math.atan2(x - o[0], z - o[2]);
        h.aim.pitch = Math.asin((y - o[1]) / Math.hypot(x - o[0], y - o[1], z - o[2]));
        run(1);
      }
    };
    const beside = (car, d) => {
      const yaw = car.state.yawRad;
      h.placePlayer(car.state.x + Math.cos(yaw) * d, car.state.z - Math.sin(yaw) * d);
      h.cam.yaw = Math.atan2(car.state.x - h.player.x, car.state.z - h.player.z);
      h.player.yaw = h.cam.yaw;
    };
    // One that is driving: the ray through the crosshair ends on its body, not on the road behind it.
    const going = t.fleet.find((x) => x.lane && x.state.forwardSpeed > 5 && Math.abs(x.state.steerAngleRad) < 0.05);
    beside(going, 9);
    h.holdAim(true);
    run(15);
    let onIt = 0;
    let gap = Infinity;
    for (let k = 0; k < 6; k++) {
      pointAt(going.state.x, going.state.y + 0.7, going.state.z);
      const hit = c.aimed;
      if (hit.kind === 'solid') {
        onIt++;
        gap = Math.min(gap, Math.hypot(hit.point[0] - going.state.x, hit.point[2] - going.state.z));
      }
    }
    out.ray = { car: going.id, speed: +going.state.forwardSpeed.toFixed(1), solid: onIt, fromMiddleM: +gap.toFixed(2) };
    expect(onIt >= 4 && gap < 2.4, `the crosshair's ray stops at a moving traffic car (${JSON.stringify(out.ray)})`);
    h.holdAim(false);
    run(5);
    // One that is waiting at the lights: the pellet aimed at its flank ends there.
    const waiting = () => t.fleet.find((x) => x.lane && x.state.forwardSpeed < 0.05 && x.ai.agent.isStoppedAtSignal);
    run(60 * 60, () => !waiting());
    const still = waiting();
    expect(Boolean(still), 'a traffic car waits at the lights');
    if (still) {
      beside(still, 8);
      h.holdAim(true);
      run(15);
      pointAt(still.state.x, still.state.y + 0.7, still.state.z);
      const shots = w.stats.shots;
      const pos = w.pellets.pool.positions;
      let last = null;
      h.attack();
      run(90, () => {
        if (w.stats.shots > shots && w.pellets.activeCount > 0) last = [pos[0], pos[1], pos[2]];
      });
      const ended = last ? Math.hypot(last[0] - still.state.x, last[2] - still.state.z) : Infinity;
      out.pellet = { car: still.id, fired: w.stats.shots - shots, aimed: c.aimed.kind, endedFromMiddleM: +ended.toFixed(2), heightM: last ? +(last[1] - still.state.y).toFixed(2) : null };
      expect(w.stats.shots === shots + 1 && ended < 2.4, `a pellet stops at a traffic car (${JSON.stringify(out.pellet)})`);
      h.holdAim(false);
      run(5);
    }
  }

  // --- driving into one -------------------------------------------------------------------------
  const mine = h.cars.find((c) => c.id === 'car-urban');
  const onStreet = (c) => c.lane && c.ai.agent.laneId === 'east-loop' && c.ai.agent.distanceOnLane > 14 && c.ai.agent.distanceOnLane < 38 && c.state.forwardSpeed > 5;
  run(60 * 90, () => !t.fleet.some(onStreet));
  const victim = t.fleet.find(onStreet);
  expect(Boolean(victim), 'a traffic car came along the cross street');
  if (!victim) return JSON.stringify(out);
  {
    // From its right, aimed where it will be in three quarters of a second.
    const v = victim.state;
    const ax = v.x + v.vx * 0.75;
    const az = v.z + v.vz * 0.75;
    const rx = -Math.cos(v.yawRad);
    const rz = Math.sin(v.yawRad);
    put(mine, ax + rx * 9, az + rz * 9, Math.atan2(-rx, -rz), 0);
    h.placePlayer(mine.state.x + rx * 2.4, mine.state.z + rz * 2.4);
    h.step(1 / 60, false);
    h.toggleMount();
    expect(h.mount.mode === 'car' && h.mount.id === mine.id, 'got into the parked car');
    put(mine, mine.state.x, mine.state.z, mine.state.yawRad, 12);
  }
  const before = { x: victim.state.x, z: victim.state.z, yaw: victim.state.yawRad };
  key('keydown', 'KeyW');
  const modes = [];
  let shoved = 0;
  let speedAfter = 0;
  let hazard = false;
  run(60 * 4, () => {
    const m = victim.ai.driver.mode;
    if (m !== 'lane' && modes[modes.length - 1] !== m) modes.push(m);
    if (m === 'knocked') speedAfter = Math.max(speedAfter, Math.hypot(victim.state.vx, victim.state.vz));
    if (modes.length) {
      key('keyup', 'KeyW');
      key('keydown', 'KeyS');
      shoved = Math.max(shoved, offLane(victim));
      hazard = hazard || victim.hazard;
      if (Math.abs(mine.state.forwardSpeed) < 0.5) {
        key('keyup', 'KeyS');
        put(mine, mine.state.x, mine.state.z, mine.state.yawRad, 0);
      }
    }
  });
  key('keyup', 'KeyW');
  key('keyup', 'KeyS');
  const lost = Object.keys(victim.parts).filter((name) => !victim.parts[name].entity.isActive);
  out.crash = {
    victim: victim.id,
    modes: modes.join('>'),
    shovedM: +shoved.toFixed(2),
    turnedRad: +Math.abs(Math.atan2(Math.sin(victim.state.yawRad - before.yaw), Math.cos(victim.state.yawRad - before.yaw))).toFixed(2),
    damage: +victim.damage.damage.toFixed(3),
    stage: victim.damage.stage,
    dentedNumbers: dented(victim),
    lost,
    mine: +mine.damage.damage.toFixed(3),
    debris: h.wrecks.counts().live,
  };
  expect(modes[0] === 'knocked', 'the traffic car was knocked off the network');
  expect(victim.damage.damage > 0.03 && dented(victim) > 20, `it is dented (${victim.damage.damage})`);
  expect(shoved > 0.6 && speedAfter > 1.5, `it was moved (${shoved} m off its lane, ${speedAfter} m/s)`);
  expect(lost.length >= 1, 'it shed a part');
  expect(hazard, 'its hazard lights came on');
  expect(mine.damage.damage > 0.03, 'the striking car is damaged too');
  if (stopAt === 'crash') {
    // On foot beside the struck car, on the side it was hit.
    h.toggleMount();
    return picture(victim.state.x, victim.state.z, mine.state.x - victim.state.x + 2, mine.state.z - victim.state.z + 3, 6);
  }

  // The player backs off; its driver sits a moment, then drives it back onto the lane.
  put(mine, mine.state.x, mine.state.z, mine.state.yawRad, 0);
  h.toggleMount();
  expect(h.mount.mode === 'foot', 'out of the car');
  put(mine, 29, -21, -Math.PI / 2, 0);
  h.placePlayer(28, -40);
  const took = run(60 * 30, () => {
    const m = victim.ai.driver.mode;
    if (modes[modes.length - 1] !== m) modes.push(m);
    return m !== 'lane' && m !== 'stalled';
  });
  out.recovery = { modes: modes.join('>'), seconds: +(took / 60).toFixed(1), stillDented: dented(victim) > 20 };
  expect(victim.lane && victim.ai.agent.enabled, `its driver brought it back to the lane (${modes.join('>')})`);
  expect(t.counts().driven === 6, 'six cars in the traffic again');

  // --- taking one over --------------------------------------------------------------------------
  // (Not a van: its roof is higher than the hero jumps, as a parked van's is.)
  const pick = () => t.fleet.find((c) => c.lane && c !== victim && c.spec.style !== 'van' && c.state.forwardSpeed > 3 && c.ai.agent.laneId === 'west-loop' && c.ai.agent.distanceOnLane > 20 && c.ai.agent.distanceOnLane < 28);
  run(60 * 120, () => !pick());
  const taken = pick();
  expect(Boolean(taken), 'a traffic car to take');
  if (!taken) return JSON.stringify(out);
  const fleetBefore = t.fleet.length;
  h.placePlayer(taken.state.x + Math.cos(taken.state.yawRad) * 2.2, taken.state.z - Math.sin(taken.state.yawRad) * 2.2);
  h.toggleMount();
  h.step(1 / 60, false);
  expect(h.mount.mode === 'car' && h.mount.id === taken.id, 'the mount key gets into a traffic car');
  expect(taken.ai.driver.mode === 'free' && !taken.lane && !taken.ai.agent.enabled, 'it is off the network: an ordinary car now');
  // At the wheel the aim button does nothing, slingshot or not: a taken traffic car is a car.
  h.holdAim(true);
  run(12);
  out.aimAtTheWheel = { held: h.combat.weapons.held, on: h.aim.on, crosshair: document.getElementById('crosshair').classList.contains('on') };
  expect(!h.aim.on && h.aim.blend === 0 && !out.aimAtTheWheel.crosshair, 'no aiming from the driving seat of a taken traffic car');
  h.holdAim(false);
  run(2);
  if (stopAt === 'drive') {
    // At the wheel of it, pulling away down the street, seen from behind.
    h.cam.yaw = taken.state.yawRad;
    key('keydown', 'KeyW');
    run(75);
    key('keyup', 'KeyW');
    out.driving = { id: h.mount.id, style: taken.spec.style, roof: taken.spec.roof, kmh: Math.round(taken.state.forwardSpeed * 3.6) };
    h.step(1 / 60, true);
    return JSON.stringify(out);
  }
  const from = { x: taken.state.x, z: taken.state.z };
  let top = 0;
  key('keydown', 'KeyW');
  run(90, () => {
    top = Math.max(top, taken.state.forwardSpeed);
  });
  key('keydown', 'KeyD');
  run(40);
  key('keyup', 'KeyD');
  key('keyup', 'KeyW');
  const turned = Math.abs(taken.state.yawRateRadPerSec);
  key('keydown', 'KeyS');
  run(60 * 4, () => taken.state.forwardSpeed > 0.4);
  key('keyup', 'KeyS');
  put(taken, taken.state.x, taken.state.z, taken.state.yawRad, 0);
  out.takeover = {
    car: `${taken.id} (${taken.spec.style})`,
    topKmh: Math.round(top * 3.6),
    droveM: +Math.hypot(taken.state.x - from.x, taken.state.z - from.z).toFixed(1),
    speedo: document.getElementById('speedo-state').textContent,
  };
  expect(top > 9, `it accelerates under the player's foot (${top} m/s)`);
  expect(turned > 0.1, 'and steers');
  expect(Math.hypot(taken.state.x - from.x, taken.state.z - from.z) > 10, 'and goes somewhere');
  // Leaving it: it stays where it is, a parked car; a replacement joins the traffic somewhere else.
  h.toggleMount();
  expect(h.mount.mode === 'foot', 'out of the taken car');
  run(5);
  const left = { x: taken.state.x, z: taken.state.z };
  let replacement = null;
  let spawnedAt = 0;
  run(60 * 25, () => {
    if (!replacement && t.fleet.length > fleetBefore) {
      replacement = t.fleet[t.fleet.length - 1];
      spawnedAt = Math.hypot(replacement.state.x - h.player.x, replacement.state.z - h.player.z);
    }
  });
  out.left = { stayed: +Math.hypot(taken.state.x - left.x, taken.state.z - left.z).toFixed(3), counts: t.counts(), replacementAtM: Math.round(spawnedAt) };
  expect(Math.hypot(taken.state.x - left.x, taken.state.z - left.z) < 0.05 && h.cars.includes(taken), 'the car stays where the player left it');
  expect(t.counts().driven === 6 && replacement && replacement.lane, 'a replacement has joined the traffic');
  expect(spawnedAt >= 29, `the replacement appeared away from the player (${spawnedAt} m)`);
  expect(h.cars.filter((c) => c.kind !== 'x').length === 4 + t.fleet.length, 'the town\'s list holds the parked cars and the traffic');

  // --- a car has a roof -------------------------------------------------------------------------
  // Stand beside the car that was left, walk at it and jump: up onto it, not stopped by an endless wall.
  const roof = taken.state.y + taken.height;
  const p = h.player;
  const side = { x: Math.cos(taken.state.yawRad), z: -Math.sin(taken.state.yawRad) };
  h.placePlayer(taken.state.x + side.x * 2.3, taken.state.z + side.z * 2.3);
  // W walks away from the camera: put the camera behind the player, looking at the car.
  h.cam.yaw = Math.atan2(-side.x, -side.z);
  run(3);
  key('keydown', 'KeyW');
  let highest = 0;
  let onTop = 0;
  run(150, (i) => {
    if (i % 40 === 5) h.jump();
    highest = Math.max(highest, p.y);
    if (p.grounded && Math.abs(p.y - roof) < 0.08 && Math.hypot(p.x - taken.state.x, p.z - taken.state.z) < 1.6) onTop++;
  });
  key('keyup', 'KeyW');
  out.roof = { roofM: +(roof - taken.state.y).toFixed(2), jumpedM: +(highest - taken.state.y).toFixed(2), framesOnTop: onTop };
  expect(onTop > 3, `the hero stood on the roof (${onTop} frames at ${roof})`);
  return JSON.stringify(out);
})()
