// A scripted fight for the boot check: punch a dummy, break a crate, kick a cone, hit a target, shove a
// pedestrian, and say what each did. Anything that did not react is logged as an error, which fails the run.
//
//   node scripts/smoke.mjs --chrome /path/to/chrome --eval "$(cat scripts/checks/combat.js)"
(() => {
  const h = window.__holtTown;
  h.stopLoop();
  const c = h.combat;
  const out = {};
  const expect = (ok, what) => {
    if (!ok) console.error(`combat check: ${what}`);
  };
  /** Advance `n` frames without drawing, pressing attack on the frames listed. */
  const run = (n, presses = [], each = null) => {
    for (let i = 0; i < n; i++) {
      if (presses.includes(i)) h.attack();
      h.step(1 / 60, false);
      if (each) each();
    }
  };
  /** Stand `d` metres south of a thing, facing it. */
  const face = (t, d = 1) => {
    h.placePlayer(t.x, t.z + d);
    h.player.yaw = Math.PI;
    run(3);
  };
  const first = (kind) => c.list.find((t) => t.kind === kind);

  // One click at a dummy: the jab lands and the dummy rocks, then stands still again.
  const dummy = first('dummy');
  face(dummy);
  let rock = 0;
  run(40, [0], () => (rock = Math.max(rock, dummy.reaction.totalDeflectionRad)));
  out.dummy = { rocked: +rock.toFixed(2), blows: c.stats.blows, sparks: c.fx.sparks.totalFired };
  expect(c.stats.blows === 1 && c.stats.hits === 1, 'one click at a dummy is one blow that lands');
  expect(rock > 0.1, `the dummy rocks (${rock})`);
  expect(c.fx.sparks.totalFired > 0 && c.fx.chips.totalFired > 0, 'a hit throws sparks and chips');
  run(240);
  expect(dummy.reaction.totalDeflectionRad < 0.01, 'the dummy comes to rest');
  expect(c.fx.sparks.activeCount === 0 && c.fx.chips.activeCount === 0, 'sparks and chips die out');

  // Three clicks at a crate: jab, hook, kick; it slides, then breaks into shards, then comes back.
  const crate = first('crate');
  face(crate, 1.05);
  const z0 = crate.z;
  run(70, [0, 6, 16]);
  out.crate = { broke: !crate.live, slid: +(z0 - crate.z).toFixed(2), shards: c.targets.debris[0] && c.targets.debris[0].set.shardEntities.length };
  expect(c.stats.last === 'break' && !crate.live, 'the third blow of the chain breaks a crate');
  expect(z0 - crate.z > 0.5, 'a crate slides away from the first blows');
  expect(c.targets.debris.length === 1 && out.crate.shards >= 6, 'a broken crate leaves shards');
  h.placePlayer(crate.home.x + 6, crate.home.z);
  run(60 * 15);
  expect(crate.live && c.targets.debris.length === 0, 'the shards are cleared away and the crate comes back');

  // A cone flies, lands, and is put back.
  const cone = first('cone');
  face(cone, 0.9);
  let top = 0;
  run(240, [0], () => (top = Math.max(top, cone.y)));
  const flew = Math.hypot(cone.x - cone.home.x, cone.z - cone.home.z);
  out.cone = { flew: +flew.toFixed(2), top: +top.toFixed(2), settled: cone.body.settled };
  expect(flew > 1 && top > 0.15 && cone.body.settled, `a struck cone flies and comes to rest (${flew} m)`);
  run(60 * 17);
  expect(Math.hypot(cone.x - cone.home.x, cone.z - cone.home.z) < 0.01, 'the cone is put back');

  // A hanging target swings.
  const board = first('board');
  face(board);
  let swing = 0;
  run(60, [0], () => (swing = Math.max(swing, board.reaction.totalDeflectionRad)));
  out.board = +swing.toFixed(2);
  expect(swing > 0.15, `a hanging target swings (${swing})`);

  // A pedestrian is shoved, hurries off, and is its old self a few seconds later.
  const person = c.people[0];
  run(2);
  face(person, 0.85);
  const pace = person.agent.desiredSpeed;
  const hits = c.stats.hits;
  run(20, [0]);
  out.person = { hit: c.stats.hits - hits, speed: +Math.hypot(person.agent.vx, person.agent.vz).toFixed(2), lean: +person.reaction.totalDeflectionRad.toFixed(2) };
  expect(c.stats.hits - hits === 1 && c.stats.last === 'stagger', 'a pedestrian can be hit');
  expect(person.agent.desiredSpeed > pace && out.person.lean > 0.05, 'a struck pedestrian flinches and hurries');
  run(60 * 5);
  expect(person.agent.desiredSpeed === pace && person.agent.maxSpeed === person.top, 'and walks on as before');

  // Not on foot: no blows.
  const blows = c.stats.blows;
  h.placePlayer(h.bike.state.x + 0.8, h.bike.state.z);
  run(2);
  h.toggleMount();
  run(30, [5]);
  expect(h.mount.mode === 'bike' && c.stats.blows === blows, 'no punching from the saddle');
  out.backend = h.backend;
  return out;
})()
