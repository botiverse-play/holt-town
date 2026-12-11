// A scripted flight for the boot check: the helicopter is a machine made of parts. Parked on its pad
// every part is on it and the rotors stand still; flown, both rotors turn (their entities, no mesh is
// rebuilt); brought down hard it loses a skid, its fuselage is dented and it sits leaning on the skid
// it has left; on foot beside it the hero is stopped by its fuselage and not by a circle round it, the
// crosshair's ray and a pellet stop on the fuselage, and both pass under the tail boom. Anything that
// did not happen is logged as an error, which fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/heli.js)"
//
// `window.__heliShot = 'pad' | 'flying' | 'landed'` before it runs stops it on that picture (for `--shot`).
(() => {
  const h = window.__holtTown;
  h.stopLoop();
  const heli = h.heli;
  const s = heli.state;
  const c = h.combat;
  const w = c.weapons;
  const out = {};
  const stopAt = window.__heliShot || '';
  const expect = (ok, what) => {
    if (!ok) console.error(`heli check: ${what}`);
  };
  const run = (n, each = null) => {
    for (let i = 0; i < n; i++) {
      h.step(1 / 60, false);
      if (each) each(i);
    }
  };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const on = () => Object.keys(heli.parts).filter((n) => heli.parts[n].entity.isActive);
  /** A picture of the machine from `dist` metres, `around` radians round it from its nose, `up` metres above its skids. */
  const picture = (dist, around, up) => {
    const a = s.yawRad + around;
    h.camera.entity.transform.setPosition(s.x + Math.sin(a) * dist, s.y + up, s.z + Math.cos(a) * dist);
    h.camera.lookAtTarget = [s.x, s.y + 1.5, s.z];
    h.camera.fovDeg = 40;
    h.engine.renderToCanvas();
  };
  /** A point of the machine's own frame (x to its left, z to its nose, y above its skids) in the world. */
  const world = (lx, ly, lz) => [s.x + lx * Math.cos(s.yawRad) + lz * Math.sin(s.yawRad), s.y + ly, s.z - lx * Math.sin(s.yawRad) + lz * Math.cos(s.yawRad)];
  /** A world point in the machine's own frame: [left, forward]. */
  const local = (x, z) => [(x - s.x) * Math.cos(s.yawRad) - (z - s.z) * Math.sin(s.yawRad), (x - s.x) * Math.sin(s.yawRad) + (z - s.z) * Math.cos(s.yawRad)];

  // Take the slingshot first: it is wanted on the pad later.
  const sling = w.pickups.find((p) => p.site && p.id === 'sling');
  h.placePlayer(sling.x + 0.4, sling.z);
  run(3);
  h.toggleMount();
  run(2);
  expect(w.held === 'sling', `picked up the slingshot (${w.held})`);

  // Parked: all of it there, nothing turning.
  const names = ['skidL', 'skidR', 'doorL', 'doorR', 'glass', 'tailRotor', 'bladeA', 'bladeB', 'bladeC', 'bladeD'];
  const angle0 = heli.rotorAngle;
  run(30);
  out.parked = { parts: on().length, turned: +(heli.rotorAngle - angle0).toFixed(3), kitHidden: !h.world.operables.heli.entity.isActive };
  expect(names.every((n) => on().includes(n)), `every part is on it (${on().join(' ')})`);
  expect(heli.rotorAngle === angle0, 'parked, the rotor stands still');
  expect(out.parked.kitHidden, 'the one-piece kit helicopter is not drawn');
  if (stopAt === 'pad') {
    picture(9, 0.9, 2.6);
    return out;
  }

  // Get in and lift off: both rotors turn, as entities, with no shape rebuilt.
  h.placePlayer(s.x + 6, s.z + 3);
  run(3);
  h.toggleMount();
  run(2);
  expect(h.mount.mode === 'heli', `got into the helicopter (${h.mount.mode})`);
  const versions = () => names.map((n) => heli.parts[n].geometry.version).join(',');
  const v0 = versions();
  const pad = s.y;
  const q0 = [...heli.rotor.transform.rotationQuaternion];
  const t0 = [...heli.parts.tailRotor.entity.transform.rotationQuaternion];
  let turned = 0;
  let tail = 0;
  let last = heli.rotorAngle;
  let lastTail = heli.tailAngle;
  const wrap = (d) => (d < 0 ? d + Math.PI * 2 : d);
  key('keydown', 'Space');
  run(240, () => {
    turned += wrap(heli.rotorAngle - last);
    tail += wrap(heli.tailAngle - lastTail);
    last = heli.rotorAngle;
    lastTail = heli.tailAngle;
  });
  key('keyup', 'Space');
  const q1 = heli.rotor.transform.rotationQuaternion;
  const t1 = heli.parts.tailRotor.entity.transform.rotationQuaternion;
  out.flying = {
    height: +(s.y - pad).toFixed(1),
    power: +heli.rotorPower.toFixed(2),
    turned: +turned.toFixed(1),
    tail: +tail.toFixed(1),
    rotorMoved: q0.some((v, i) => Math.abs(v - q1[i]) > 1e-3),
    tailMoved: t0.some((v, i) => Math.abs(v - t1[i]) > 1e-3),
    rebuilt: versions() !== v0,
  };
  expect(s.y - pad > 6 && !s.isGrounded, `it climbed off the pad (${out.flying.height} m)`);
  expect(turned > 30 && tail > turned * 1.5, `the rotor angle advances, the tail rotor's faster (${out.flying.turned}, ${out.flying.tail} rad)`);
  expect(out.flying.rotorMoved && out.flying.tailMoved, 'the rotor entities are what turn');
  expect(!out.flying.rebuilt, 'no shape is rebuilt to turn them');
  expect(on().length === names.length && heli.damage.stage === 0, 'flying does it no harm');
  if (stopAt === 'flying') {
    picture(11, 2.4, 3.2);
    return out;
  }

  // Come down hard. (With a sound engine the collective flares every landing: the check lets it fall the last metres.)
  const rest = Float32Array.from(heli.fuselage.vertices);
  const debris0 = h.wrecks.counts().live;
  let dropped = false;
  let touchdown = 0;
  let stage = 0;
  key('keydown', 'ShiftLeft');
  run(600, () => {
    if (!dropped && heli.height < 2.2) dropped = true;
    if (dropped && !s.isGrounded) s.vy = Math.min(s.vy, -7.5);
    if (heli.damage.stage > stage) {
      stage = heli.damage.stage;
      touchdown = heli.damage.damage;
    }
  });
  key('keyup', 'ShiftLeft');
  run(60);
  const gone = names.filter((n) => !on().includes(n));
  const dented = rest.some((v, i) => Math.abs(v - heli.fuselage.vertices[i]) > 1e-4);
  out.landed = {
    grounded: s.isGrounded,
    stage: heli.damage.stage,
    damage: +touchdown.toFixed(2),
    gone: gone.join(' '),
    dented,
    scrap: h.wrecks.counts().live - debris0,
    roll: +heli.sag.roll.toFixed(2),
    drop: +heli.sag.drop.toFixed(2),
    yaw: heli.condition.yaw,
  };
  expect(s.isGrounded && heli.damage.stage >= 1, `it came down hard enough to be damaged (${JSON.stringify(out.landed)})`);
  expect(gone.some((n) => n.startsWith('skid')), `a skid came off (${gone.join(' ') || 'nothing'})`);
  expect(dented, 'the belly is dented');
  expect(out.landed.scrap >= 2, `the skid and scrap are lying about as debris (${out.landed.scrap})`);
  expect(Math.abs(heli.sag.roll) > 0.2, `it leans onto the side that lost its skid (${out.landed.roll})`);
  expect(heli.rotorAngle !== last || heli.rotorPower > 0.3, 'the rotor is still turning on the ground');
  if (stopAt === 'landed') {
    picture(8.5, gone.includes('skidL') ? 1.0 : -1.0, 1.7);
    return out;
  }

  // Get out onto the pad. The fuselage is what stops someone walking at it, not a circle round the machine.
  h.toggleMount();
  run(5);
  expect(h.mount.mode === 'foot', `got out (${h.mount.mode})`);
  const side = local(h.player.x, h.player.z)[0] >= 0 ? 1 : -1;
  const [bx, , bz] = world(side * 3, 0, 0.2);
  h.placePlayer(bx, bz);
  h.player.y = s.y;
  h.cam.yaw = Math.atan2(s.x - bx, s.z - bz);
  run(3);
  let nearest = Infinity;
  key('keydown', 'KeyW');
  run(150, () => (nearest = Math.min(nearest, Math.abs(local(h.player.x, h.player.z)[0]))));
  key('keyup', 'KeyW');
  out.walk = { nearest: +nearest.toFixed(2), y: +(h.player.y - s.y).toFixed(2) };
  expect(nearest > 0.92 + 0.36 - 0.25 && nearest < 1.6, `walking at its side stops at the fuselage (${out.walk.nearest} m from its centre line)`);

  // The crosshair on the fuselage: something solid, at the fuselage's distance. A pellet stops there too.
  const [px, , pz] = world(side * 7, 0, 0.2);
  h.placePlayer(px, pz);
  h.player.y = s.y;
  h.cam.yaw = Math.atan2(s.x - px, s.z - pz);
  h.player.yaw = h.cam.yaw;
  run(5);
  h.holdAim(true);
  run(20);
  const pointAt = (x, y, z) => {
    for (let k = 0; k < 12; k++) {
      const o = h.sight.origin;
      const d = Math.hypot(x - o[0], y - o[1], z - o[2]);
      h.cam.yaw = Math.atan2(x - o[0], z - o[2]);
      h.aim.pitch = Math.asin((y - o[1]) / d);
      run(1);
    }
  };
  const body = world(0, 1.3, 0.2);
  pointAt(...body);
  const toCentre = Math.hypot(body[0] - h.sight.origin[0], body[2] - h.sight.origin[2]);
  const struck = local(c.aimed.point[0], c.aimed.point[2]);
  out.aim = { on: c.aimed.kind, distance: +c.aimed.distance.toFixed(2), toCentre: +toCentre.toFixed(2), left: +struck[0].toFixed(2) };
  expect(c.aimed.kind === 'solid' && Math.abs(Math.abs(struck[0]) - 0.92) < 0.15, `the crosshair's ray stops on the side of the fuselage (${JSON.stringify(out.aim)})`);
  const pos = w.pellets.pool.positions;
  const shots = w.stats.shots;
  let end = null;
  h.attack();
  run(90, () => {
    if (w.stats.shots > shots && w.pellets.activeCount > 0) end = [pos[0], pos[1], pos[2]];
  });
  const fell = end ? local(end[0], end[2]) : [NaN, NaN];
  out.pellet = { fired: w.stats.shots - shots, left: +fell[0].toFixed(2), forward: +fell[1].toFixed(2), y: end ? +(end[1] - s.y).toFixed(2) : null };
  expect(w.stats.shots === shots + 1 && end && Math.abs(fell[0]) > 0.7 && Math.abs(fell[0]) < 2.6 && Math.sign(fell[0]) === side, `a pellet stops at the fuselage, on the near side (${JSON.stringify(out.pellet)})`);
  // Under the tail boom there is nothing: the ray goes through to whatever is behind.
  const under = world(0, 0.6, -2.6);
  pointAt(...under);
  const past = local(c.aimed.point[0], c.aimed.point[2]);
  out.under = { on: c.aimed.kind, left: +past[0].toFixed(2) };
  expect(!(c.aimed.kind === 'solid' && Math.abs(past[0]) < 0.3), `the ray passes under the tail boom (${JSON.stringify(out.under)})`);
  // And the boom itself is solid.
  pointAt(...world(0, 1.52 - heli.sag.drop, -2.6)); // (it sits lower with a skid gone)
  const boom = local(c.aimed.point[0], c.aimed.point[2]);
  out.boom = { on: c.aimed.kind, left: +boom[0].toFixed(2) };
  expect(c.aimed.kind === 'solid' && Math.abs(boom[0]) < 0.4, `the crosshair's ray stops on the tail boom (${JSON.stringify(out.boom)})`);
  h.holdAim(false);
  run(5);
  return out;
})()
