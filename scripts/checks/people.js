// A scripted walk for the boot check: the townsfolk are bodies like the hero's. A crate is put down on
// a pedestrian's way: they go round it, never through it. One is put down right against them: they
// push it along as the hero would, at the pace their own walk gives it. A car parked across their
// way is not walked through either. A crate thrown at a pedestrian knocks them down, and one thrown at
// the hero knocks the hero down: thrown, lying, up again, by the same steps. The hero and a pedestrian
// who walk into each other both give way. A pellet strikes a pedestrian as it strikes a dummy. Anything that did not happen is logged as an error, which
// fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --no-crash --query "?seed=1&hour=12&weather=clear" --eval "$(cat scripts/checks/people.js)"
//
// `window.__peopleShot = 'round' | 'down'` before it runs stops it on that picture (for `--shot`).
(() => {
  const h = window.__holtTown;
  h.stopLoop();
  const k = h.knocks;
  const out = {};
  const stopAt = window.__peopleShot || '';
  const expect = (ok, what) => {
    if (!ok) console.error(`people check: ${what}`);
  };
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const run = (n, each = null) => {
    for (let i = 0; i < n; i++) {
      h.step(1 / 60, false);
      if (each) each(i);
    }
  };
  /** Look at (x, z) from `d` metres off toward (sx, sz), and draw a frame. */
  const picture = (x, z, sx, sz, d) => {
    const n = Math.hypot(sx, sz) || 1;
    if (!h.player.down) h.placePlayer(x + (sx / n) * d, z + (sz / n) * d);
    h.cam.yaw = Math.atan2(x - h.player.x, z - h.player.z);
    h.step(1 / 60, false);
    h.step(1 / 60, true);
    return JSON.stringify(out);
  };
  const BODY = 0.36; // the radius of a body on foot (src/logic/foot.js)
  /** How far a body's circle is inside a loose thing's outline (m; 0 or less: outside). */
  const inside = (body, thing) => {
    const c = thing.collider;
    if (c.kind === 'circle') return c.r + BODY - Math.hypot(body.x - c.x, body.z - c.z);
    const s = Math.sin(-c.yaw);
    const co = Math.cos(-c.yaw);
    const lx = (body.x - c.x) * co + (body.z - c.z) * s;
    const lz = -(body.x - c.x) * s + (body.z - c.z) * co;
    const dx = Math.max(0, Math.abs(lx) - c.hx);
    const dz = Math.max(0, Math.abs(lz) - c.hz);
    return BODY - Math.hypot(dx, dz);
  };
  const put = (thing, x, z) => {
    k.bodies.place(thing.body, x, thing.half[1], z, 0);
    thing.outlined = false;
  };
  const ahead = (w, d) => [w.body.x + Math.sin(w.agent._yawRad) * d, w.body.z + Math.cos(w.agent._yawRad) * d];
  const hero = k.people.find((p) => p.hero);
  const crates = k.props.props.filter((p) => p.spec.kind === 'crate');
  const big = h.combat.targets.list.filter((t) => t.kind === 'crate').map((t) => t.thing);
  run(120);
  try {

  // --- the same body ------------------------------------------------------------------------------
  out.people = { townsfolk: k.walkers.length, bodies: k.people.length };
  expect(hero && k.people.length === k.walkers.length + 1, 'the hero is one of the people of the town');
  expect(k.walkers.every((w) => w.body && 'grounded' in w.body && 'pace' in w.body && w.body !== h.player), 'each pedestrian has a body on foot of their own, of the hero\'s kind');
  expect(k.walkers.every((w) => Math.abs(w.agent._worldX - w.body.x) < 1e-6 && Math.abs(w.chibi.root.transform.position[2] - w.body.z) < 1e-6), 'and stands where that body is');

  // --- a crate on the way: round it, never through it ----------------------------------------------
  // On the long straight of the quay walk, well short of its end.
  const stroller = k.walkers.filter((w) => w.agent.walkwayId === 'quay').sort((a, b) => Math.abs(a.body.x) - Math.abs(b.body.x))[0];
  h.placePlayer(stroller.body.x, stroller.body.z - 12);
  {
    const thing = big[0];
    const [cx, cz] = ahead(stroller, 3.2);
    put(thing, cx, cz);
    const from = [stroller.body.x, stroller.body.z];
    const dir = [Math.sin(stroller.agent._yawRad), Math.cos(stroller.agent._yawRad)];
    let deepest = -9;
    let aside = 0;
    let passed = -1;
    let shown = false;
    run(60 * 9, (i) => {
      deepest = Math.max(deepest, inside(stroller.body, thing));
      const along = (stroller.body.x - cx) * dir[0] + (stroller.body.z - cz) * dir[1];
      const across = (stroller.body.x - cx) * dir[1] - (stroller.body.z - cz) * dir[0];
      if (Math.abs(along) < 0.5) aside = Math.max(aside, Math.abs(across));
      if (passed < 0 && along > 1) passed = i / 60;
      if (stopAt === 'round' && !shown && along > -0.25) {
        shown = true;
        throw { shot: picture(cx, cz, -dir[1] * 0.6 - dir[0], dir[0] * 0.6 - dir[1], 4.5) };
      }
    });
    const moved = Math.hypot(thing.body.position[0] - cx, thing.body.position[2] - cz);
    out.round = { deepest: +deepest.toFixed(3), aside: +aside.toFixed(2), passedAfterSec: +passed.toFixed(1), crateMoved: +moved.toFixed(2), went: +Math.hypot(stroller.body.x - from[0], stroller.body.z - from[1]).toFixed(1) };
    expect(deepest < 0.02, `a pedestrian never overlaps a crate on their way (${deepest.toFixed(3)} m)`);
    expect(passed > 0 && passed < 8, `and gets past it (${passed.toFixed(1)} s)`);
    expect(aside > 0.6, `by going round (${aside.toFixed(2)} m to the side as they pass)`);
    expect(moved < 1.5, `not by shoving it out of the way (${moved.toFixed(2)} m)`);
  }

  // --- a crate right against them: it is pushed, as the hero pushes it ------------------------------
  {
    const thing = crates[0];
    const w = stroller;
    const dir = [Math.sin(w.agent._yawRad), Math.cos(w.agent._yawRad)];
    const [cx, cz] = ahead(w, 0.36 + 0.32 + 0.02);
    put(thing, cx, cz);
    let deepest = -9;
    let pace = 0;
    let walk = 0;
    run(40, () => {
      deepest = Math.max(deepest, inside(w.body, thing));
      pace = Math.max(pace, thing.body.velocity[0] * dir[0] + thing.body.velocity[2] * dir[1]);
      walk = Math.max(walk, Math.hypot(w.agent.vx, w.agent.vz));
    });
    const moved = Math.hypot(thing.body.position[0] - cx, thing.body.position[2] - cz);
    out.bump = { deepest: +deepest.toFixed(3), crateMoved: +moved.toFixed(2), cratePace: +pace.toFixed(2), wanted: +walk.toFixed(2) };
    expect(deepest < 0.02, `boxed in by a crate they still do not overlap it (${deepest.toFixed(3)} m)`);
    expect(moved > 0.05, `they bump it and it moves (${moved.toFixed(2)} m)`);
    expect(pace > 0.2 && pace < walk, `at less than their own walking pace (${pace.toFixed(2)} of ${walk.toFixed(2)} m/s)`);
    k.props.goHome(thing);
  }

  // --- a car parked across the way -----------------------------------------------------------------
  {
    const w = k.walkers.filter((x) => x.agent.walkwayId === 'market' && x.knock.phase === 'up')[0];
    const car = h.cars.find((c) => c.id === 'car-urban');
    const home = [car.state.x, car.state.z, car.state.yawRad];
    const [cx, cz] = ahead(w, 5);
    car.state.x = cx;
    car.state.z = cz;
    car.state.yawRad = w.agent._yawRad + Math.PI / 2;
    h.placePlayer(cx + 9, cz + 9);
    let deepest = -9;
    const from = [w.body.x, w.body.z];
    run(60 * 12, () => {
      const s = car.state;
      for (const off of [-1.25, 0, 1.25]) {
        const x = s.x + Math.sin(s.yawRad) * off;
        const z = s.z + Math.cos(s.yawRad) * off;
        deepest = Math.max(deepest, 0.9 + BODY - Math.hypot(w.body.x - x, w.body.z - z));
      }
    });
    out.car = { deepest: +deepest.toFixed(3), went: +Math.hypot(w.body.x - from[0], w.body.z - from[1]).toFixed(1) };
    expect(out.car.went > 7, `and finds a way round it (${out.car.went} m in 12 s)`);
    expect(deepest < 0.25, `a pedestrian does not walk through a parked car (${deepest.toFixed(3)} m into its circles)`);
    [car.state.x, car.state.z, car.state.yawRad] = home;
  }

  // --- knocked down by the same thing, the same way -------------------------------------------------
  const felled = (person, thing, shot, dx = 1, dz = 0, speed = 9) => {
    const b = person.body;
    put(thing, b.x - dx * 2.4, b.z - dz * 2.4);
    thing.body.position[1] = b.y + 0.6;
    k.bodies.kick(thing.body, dx * speed, 0.6, dz * speed);
    const phases = [];
    let top = 0;
    let far = 0;
    const from = [b.x, b.z];
    run(60 * 12, (i) => {
      const phase = person.knock.phase;
      if (phases[phases.length - 1] !== phase) phases.push(phase);
      const hips = person.figure ? person.figure.position : [b.x, 0, b.z];
      if (phase === 'flying') {
        top = Math.max(top, hips[1]);
        far = Math.max(far, Math.hypot(hips[0] - from[0], hips[2] - from[1]));
      }
      if (shot && stopAt === 'down' && phase === 'lying') throw { shot: picture(b.x, b.z, 0.6, -1, 3.4) };
      if (phases.length > 1 && phase === 'up') return;
    });
    return { phases: phases.join('>'), top: +top.toFixed(2), far: +far.toFixed(2) };
  };
  {
    const w = k.walkers.filter((x) => x.agent.walkwayId === 'garden' && x.knock.phase === 'up')[0];
    h.placePlayer(w.body.x + 8, w.body.z + 8);
    run(5);
    out.pedestrianDown = felled(w, crates[1], false);
    expect(out.pedestrianDown.phases === 'up>flying>lying>rising>up', `a crate thrown at a pedestrian knocks them down and they get up (${out.pedestrianDown.phases})`);
    k.props.goHome(crates[1]);

    h.placePlayer(27, -29);
    h.cam.yaw = 0;
    run(10);
    const before = [h.player.x, h.player.z];
    key('keydown', 'KeyW');
    out.heroDown = felled(hero, crates[2], true, 0, 1, 13); // from behind, faster than they walk
    const lay = [h.player.x, h.player.z];
    expect(out.heroDown.phases === 'up>flying>lying>rising>up', `a crate thrown at the hero knocks the hero down the same way (${out.heroDown.phases})`);
    expect(out.heroDown.far > 0.5 && out.heroDown.top > 0.3, `thrown, not just tipped (${out.heroDown.far} m, ${out.heroDown.top} m up)`);
    expect(Math.hypot(lay[0] - before[0], lay[1] - before[1]) > 0.5 && !h.player.down && !h.player.limp, 'the hero gets up where they came to lie');
    // W was held all the while: down, it did nothing; up again, it walks.
    run(60);
    key('keyup', 'KeyW');
    out.heroDown.walkedOn = +(h.player.z - lay[1]).toFixed(2);
    expect(h.player.z - lay[1] > 1.5 && h.player.grounded, `and walks on (${out.heroDown.walkedOn} m)`);
    k.props.goHome(crates[2]);
    // A cone is too light to knock anyone down.
    const cone = k.props.props.find((p) => p.spec.kind === 'cone');
    h.placePlayer(27, -29);
    run(5);
    put(cone, 27, -29 - 2);
    k.bodies.kick(cone.body, 0, 0.4, 12);
    run(90);
    expect(hero.knock.phase === 'up' && !h.player.down, 'a cone thrown at the hero does not');
    k.props.goHome(cone);
  }

  // --- two bodies meet ------------------------------------------------------------------------------
  {
    const w = k.walkers.filter((x) => x.agent.walkwayId === 'quay' && x.knock.phase === 'up' && x !== stroller)[0] || stroller;
    const [x, z] = ahead(w, 2.5);
    h.placePlayer(x, z);
    h.cam.yaw = w.agent._yawRad + Math.PI; // toward them
    h.player.yaw = h.cam.yaw;
    let closest = 9;
    let touched = 0;
    let heroPace = 9;
    let last = [h.player.x, h.player.z];
    key('keydown', 'KeyW');
    run(70, () => {
      const d = Math.hypot(w.body.x - h.player.x, w.body.z - h.player.z);
      closest = Math.min(closest, d);
      if (d < 0.69) {
        touched++;
        heroPace = Math.min(heroPace, Math.hypot(h.player.x - last[0], h.player.z - last[1]) * 60);
      }
      last = [h.player.x, h.player.z];
    });
    key('keyup', 'KeyW');
    out.meet = { closest: +closest.toFixed(2), touched, heroPace: +heroPace.toFixed(2) };
    expect(closest > 0.6, `the hero and a pedestrian do not pass through each other (${closest.toFixed(2)} m)`);
    expect(touched > 3 && heroPace < 3.4, `walking into them slows the hero (${heroPace.toFixed(2)} m/s)`);
    expect(w.knock.phase === 'up', 'and knocks nobody down');
  }

  // --- a pellet strikes a pedestrian as it strikes a dummy --------------------------------------------
  {
    const c = h.combat;
    const sling = c.weapons.pickups.find((p) => p.site && p.id === 'sling');
    h.placePlayer(sling.x + 0.4, sling.z);
    run(3);
    h.toggleMount();
    run(2);
    expect(c.weapons.held === 'sling', `picked up the slingshot (${c.weapons.held})`);
    const w = k.walkers.filter((x) => x.agent.walkwayId === 'quay' && x.knock.phase === 'up' && x.speed > 0.5)[0] || stroller;
    const person = c.people.find((p) => p.walker === w);
    // In front of them, on their way: they walk straight at the shot.
    const [x, z] = ahead(w, 7);
    h.placePlayer(x, z);
    h.cam.yaw = w.agent._yawRad + Math.PI;
    h.player.yaw = h.cam.yaw;
    run(3);
    const hits = c.stats.pelletHits;
    const landed = c.weapons.stats.landed;
    const from = [w.body.x, w.body.z];
    const dir = [Math.sin(h.cam.yaw), Math.cos(h.cam.yaw)];
    h.attack();
    let lean = 0;
    let back = 0;
    run(45, () => {
      lean = Math.max(lean, person.reaction.totalDeflectionRad);
      back = Math.max(back, (w.body.x - from[0]) * dir[0] + (w.body.z - from[1]) * dir[1]);
    });
    out.pellet = { hit: c.stats.pelletHits - hits, landed: c.weapons.stats.landed - landed, last: c.stats.last, lean: +lean.toFixed(2), back: +back.toFixed(2), phase: w.knock.phase };
    expect(c.stats.pelletHits === hits + 1 && c.weapons.stats.landed === landed + 1 && c.stats.last === 'stagger', `a pellet strikes a pedestrian (${JSON.stringify(out.pellet)})`);
    expect(lean > 0.05 && back > 0.1, `who flinches and is driven back by it, body and all (${JSON.stringify(out.pellet)})`);
  }
  } catch (e) {
    if (!e || !e.shot) throw e; // stopped on a picture
  }
  return JSON.stringify(out);
})()
