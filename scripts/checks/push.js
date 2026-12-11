// A scripted walk for the boot check: someone on foot pushes loose things along. Walk into each kind of
// loose thing (cone, parcel, bin, crate, and the big crate that can also be broken) and see it driven
// ahead at a walking pace, slower the heavier it is, with the walker slowed to the same pace; sprint
// into a crate and see it knocked away; push a crate against a wall and see both stop there without
// the crate entering the wall; jump onto a crate and stand on it; walk into a training dummy and see
// it stay where it is. Anything that did not happen is logged as an error, which fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/push.js)"
//
// `window.__pushShot = 'push'` before it runs stops it on a picture of the hero pushing a crate (for `--shot`).
(() => {
  const h = window.__holtTown;
  h.stopLoop();
  const k = h.knocks;
  const out = {};
  const expect = (ok, what) => {
    if (!ok) console.error(`push check: ${what}`);
  };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const WALK = 3.6;
  try {

  /** A strip of open, level ground `len` metres long going north from (x, z), with nothing loose on it. */
  const open = (x, z, len) => {
    for (let d = -1.5; d <= len; d += 0.5) {
      if (h.collision.blocked(x, z + d, 1.3)) return false;
      if (k.looseNear(x, z + d, 1.6).length) return false;
    }
    return true;
  };
  const strips = [];
  // In the two squares, clear of the pedestrians' walkway round the market.
  for (const x0 of [12, -40]) {
    for (let x = x0; x <= x0 + 30 && strips.length < 8; x += 2.5) {
      for (let z = -41; z <= -22 && strips.length < 8; z += 3) {
        if (open(x, z, 11) && !strips.some((s) => Math.abs(s.x - x) < 2.4 && Math.abs(s.z - z) < 13)) strips.push({ x, z });
      }
    }
  }
  out.strips = strips.map((s) => `${s.x},${s.z}`).join(' ');
  expect(strips.length >= 6, `open ground to push things on (${strips.length} strips)`);

  /** Put a loose thing down at rest at (x, z), and the hero `back` metres south of it, looking north. */
  const setUp = (thing, x, z, back = 1.6) => {
    k.bodies.place(thing.body, x, thing.half[1], z, 0);
    thing.outlined = false;
    h.placePlayer(x, z - back);
    h.cam.yaw = 0;
    h.player.yaw = 0;
    for (let i = 0; i < 5; i++) h.step(1 / 60, false);
  };
  /** Hold a key for `n` frames; `each(i)` is called after every one. */
  const hold = (codes, n, each = null) => {
    for (const c of codes) key('keydown', c);
    for (let i = 0; i < n; i++) {
      h.step(1 / 60, false);
      if (each) each(i);
    }
    for (const c of codes) key('keyup', c);
  };

  // --- every kind is pushed along at a walk, the heavier the slower ---------------------------------
  const prop = (kind) => k.props.props.find((p) => p.spec.kind === kind && p.spec.tier === 0);
  const big = h.combat.targets.list.find((t) => t.kind === 'crate');
  const kinds = [['cone', prop('cone')], ['parcel', prop('parcel')], ['bin', prop('bin')], ['crate', prop('crate')], ['bigCrate', big.thing]];
  out.push = {};
  let shown = false;
  kinds.forEach(([name, thing], i) => {
    const s = strips[i];
    setUp(thing, s.x, s.z);
    const p = thing.body.position;
    const start = p[2];
    let top = 0;
    let heroTop = 0;
    let z1 = 0;
    let hz1 = 0;
    let rough = 0;
    let last = 0;
    hold(['KeyW'], 150, (f) => {
      top = Math.max(top, p[1] - thing.half[1]);
      heroTop = Math.max(heroTop, h.player.y);
      if (f === 59) {
        z1 = p[2];
        hz1 = h.player.z;
      }
      // Once it is going, how unevenly the walker moves from one frame to the next.
      if (f >= 60) rough = Math.max(rough, Math.abs(h.player.speed - last));
      last = h.player.speed;
      if (name === 'crate' && f === 100 && window.__pushShot === 'push' && !shown) {
        shown = true;
        h.cam.yaw = 0.9;
        h.step(1 / 60, false);
        h.step(1 / 60, true);
        throw { shot: true };
      }
    });
    const pace = (p[2] - z1) / 1.5;
    const hero = (h.player.z - hz1) / 1.5;
    out.push[name] = { mass: thing.mass, pace: +pace.toFixed(2), hero: +hero.toFixed(2), moved: +(p[2] - start).toFixed(2), hop: +top.toFixed(2), rough: +rough.toFixed(2) };
    expect(p[2] - start > 2, `${name}: walking into it pushes it along (${(p[2] - start).toFixed(2)} m)`);
    expect(pace > 0.8 && pace < WALK * 0.97, `${name}: at a walking pace, and slower than walking free (${pace.toFixed(2)} m/s)`);
    expect(Math.abs(hero - pace) < 0.25, `${name}: the walker goes at the pace of what they push (${hero.toFixed(2)} against ${pace.toFixed(2)})`);
    expect(Math.abs(p[0] - s.x) < 0.6, `${name}: it goes the way it is pushed`);
    expect(top < 0.2 && heroTop < 0.05, `${name}: nothing leaves the ground (${top.toFixed(2)} m, the walker ${heroTop.toFixed(2)} m)`);
    expect(rough < 0.9, `${name}: the walker moves evenly (${rough.toFixed(2)} m/s between frames)`);
    // Let go: it stops within a stride, and stays.
    for (let f = 0; f < 90; f++) h.step(1 / 60, false);
    const rest = p[2];
    for (let f = 0; f < 30; f++) h.step(1 / 60, false);
    expect(Math.abs(p[2] - rest) < 0.02, `${name}: let go of, it stops`);
  });
  const paces = kinds.map(([name]) => out.push[name].pace);
  expect(paces.every((v, i) => i === 0 || v < paces[i - 1] + 0.05), `heavier things are pushed more slowly (${paces.join(' > ')})`);
  expect(paces[0] - paces[4] > 0.8, 'a cone goes much faster than a big crate');

  // --- at a run it is knocked away ------------------------------------------------------------------
  {
    const thing = prop('crate');
    const s = strips[5];
    setUp(thing, s.x, s.z, 6);
    const p = thing.body.position;
    let fastest = 0;
    let top = 0;
    let slowest = 99;
    let met = -1;
    hold(['KeyW', 'ShiftLeft'], 130, (f) => {
      fastest = Math.max(fastest, Math.hypot(thing.body.velocity[0], thing.body.velocity[2]));
      top = Math.max(top, p[1] - thing.half[1]);
      if (met < 0 && thing.body.awake) met = f;
      if (met >= 0 && f < met + 30) slowest = Math.min(slowest, h.player.speed);
    });
    out.sprint = { fastest: +fastest.toFixed(2), hop: +top.toFixed(2), flew: +(p[2] - s.z).toFixed(2), slowest: +slowest.toFixed(2) };
    expect(met > 0 && fastest > 4.6, `sprinting into a crate knocks it away (${fastest.toFixed(2)} m/s)`);
    expect(top > 0.05, 'and it hops');
    expect(slowest > 2 && slowest < 5.5, `the runner is checked but not stopped (${slowest.toFixed(2)} m/s)`);
  }

  // --- against a wall: the crate stops, the walker stops, the crate stays outside --------------------
  {
    const walls = h.collision.colliders.filter((c) => c.kind === 'box' && Math.abs(c.yaw || 0) < 0.01 && c.hx > 2 && (c.top ?? 99) > 3 && c.z < -12 && c.x > 6);
    let site = null;
    for (const w of walls) {
      const z = w.z - w.hz; // its south face
      const x = w.x;
      let clear = !h.collision.blocked(x, z - 0.5, 0.45);
      for (let d = 1; d <= 5 && clear; d += 0.5) clear = !h.collision.blocked(x, z - d, 1) && !k.looseNear(x, z - d, 1.5).length;
      if (clear) {
        site = { x, z, w };
        break;
      }
    }
    expect(site, 'a wall with open ground south of it');
    if (site) {
      const thing = kinds[3][1];
      setUp(thing, site.x, site.z - 1.6, 1.4);
      const p = thing.body.position;
      let deepest = 0;
      let spread = 0;
      let heroSpread = 0;
      let restZ = 0;
      let heroZ = 0;
      hold(['KeyW'], 240, (f) => {
        deepest = Math.max(deepest, p[2] + thing.half[2] - site.z);
        if (f === 150) {
          restZ = p[2];
          heroZ = h.player.z;
        }
        if (f > 150) {
          spread = Math.max(spread, Math.abs(p[2] - restZ));
          heroSpread = Math.max(heroSpread, Math.abs(h.player.z - heroZ));
        }
      });
      out.wall = { into: +deepest.toFixed(3), crateShake: +spread.toFixed(3), heroShake: +heroSpread.toFixed(3), gap: +(p[2] - h.player.z).toFixed(2), top: +(p[1] - thing.half[1]).toFixed(2) };
      expect(deepest < 0.06, `the crate does not go into the wall (${deepest.toFixed(3)} m)`);
      expect(spread < 0.03 && heroSpread < 0.03, `pressed against the wall nothing shakes (crate ${spread.toFixed(3)} m, walker ${heroSpread.toFixed(3)} m)`);
      expect(p[2] - h.player.z > 0.6 && p[2] - h.player.z < 0.75, 'the walker stands against the crate, not in it');
      expect(p[1] - thing.half[1] < 0.05, 'the crate is not squeezed upward');
    }
  }

  // --- standing on a crate --------------------------------------------------------------------------
  {
    const thing = big.thing;
    const s = strips[6] || strips[0];
    setUp(thing, s.x, s.z, 1.15);
    const p = thing.body.position;
    h.jump();
    let top = 0;
    hold(['KeyW'], 34, () => (top = Math.max(top, h.player.y)));
    let drift = 0;
    let heroTop = 0;
    const at = [p[0], p[2]];
    for (let f = 0; f < 180; f++) {
      h.step(1 / 60, false);
      drift = Math.max(drift, Math.hypot(p[0] - at[0], p[2] - at[1]));
      heroTop = Math.max(heroTop, h.player.y);
    }
    out.stand = { on: +h.player.y.toFixed(2), crateTop: +(p[1] + thing.half[1]).toFixed(2), apex: +top.toFixed(2), drift: +drift.toFixed(3), grounded: h.player.grounded };
    expect(h.player.grounded && Math.abs(h.player.y - (p[1] + thing.half[1])) < 0.03, `jumped onto a crate, the hero stands on its top (${h.player.y.toFixed(2)} m)`);
    expect(heroTop < top + 0.02 && drift < 0.05, 'and neither is thrown about while they stand there');
  }

  // --- what is fixed in the ground stays ------------------------------------------------------------
  {
    const dummy = h.combat.targets.list.find((t) => t.kind === 'dummy');
    h.placePlayer(dummy.x, dummy.z - 1.5);
    h.cam.yaw = 0;
    h.player.yaw = 0;
    const at = [dummy.x, dummy.z];
    hold(['KeyW'], 120);
    out.dummy = { gap: +(dummy.z - h.player.z).toFixed(2) };
    expect(dummy.x === at[0] && dummy.z === at[1] && dummy.z - h.player.z > 0.5, 'a training dummy stays where it stands, and is not walked through');
  }
  } catch (e) {
    if (!e || !e.shot) throw e; // stopped on a picture
  }
  return JSON.stringify(out);
})()
