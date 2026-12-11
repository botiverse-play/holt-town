// A scripted fight for the boot check: punch a dummy, break a crate, kick a cone, hit a target, shove a
// pedestrian, then pick up, swing, shoot, switch and put down the weapons, and say what each did.
// Anything that did not react is logged as an error, which fails the run.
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

  // --- weapons ---------------------------------------------------------------------------------
  const w = c.weapons;
  const lying = (id) => w.pickups.find((p) => p.site && p.id === id);
  const text = (id) => document.getElementById(id).textContent.replace(/\s+/g, ' ').trim();
  /** Walk up to weapon `id` where it lies and press the mount key. */
  const fetch = (id) => {
    const p = lying(id);
    h.placePlayer(p.x + 0.4, p.z);
    run(3);
    const offered = text('btn-mount');
    h.toggleMount();
    run(2);
    return offered;
  };

  // The wooden sword: offered on the mount button, picked up with the same key, and in the hand.
  const offered = fetch('sword');
  const inHand = h.player.hero.joints.Hand_R.children.find((e) => e.name === 'Held_sword');
  out.sword = { offered, held: w.held, arms: text('arms'), mode: h.mount.mode };
  expect(offered === '捡木剑' && w.held === 'sword' && h.mount.mode === 'foot', `E picks up the sword lying in reach (${offered}, ${w.held})`);
  expect(inHand && inHand.isActive && !lying('sword').live, 'the sword is in the right hand and gone from the ground');
  expect(/木剑/.test(out.sword.arms), `the HUD names what is held (${out.sword.arms})`);
  // It follows the hand through a slash: the tip travels much farther than a fist does.
  face(dummy);
  const tipOf = () => inHand.children.find((e) => e.name === 'Blade').transform.getWorldPosition();
  let travel = 0;
  let last = [...tipOf()];
  rock = 0;
  const hitsBefore = c.stats.hits;
  run(40, [0], () => {
    const t = tipOf();
    travel += Math.hypot(t[0] - last[0], t[1] - last[1], t[2] - last[2]);
    last = [...t];
    rock = Math.max(rock, dummy.reaction.totalDeflectionRad);
  });
  out.sword.travel = +travel.toFixed(2);
  out.sword.rocked = +rock.toFixed(2);
  expect(c.stats.hits === hitsBefore + 1 && rock > out.dummy.rocked, `a slash lands harder than a jab (${rock} against ${out.dummy.rocked})`);
  expect(travel > 1.5, `the blade sweeps with the arm (${travel} m)`);
  run(200);

  // The bat: two blows break a crate, and a cone goes farther than a kick sends it.
  fetch('bat');
  expect(w.held === 'bat' && w.inventory.slots.join() === 'sword,bat', `the bat goes in the second place (${w.inventory.slots})`);
  const crate2 = c.list.filter((t) => t.kind === 'crate')[1];
  face(crate2, 1.2);
  run(80, [0, 10]);
  out.bat = { broke: !crate2.live, last: c.stats.last };
  expect(!crate2.live, 'a swing and a smash break a crate');
  const cone2 = c.list.filter((t) => t.kind === 'cone')[5];
  face(cone2, 1.1);
  run(240, [0]);
  out.bat.coneFlew = +Math.hypot(cone2.x - cone2.home.x, cone2.z - cone2.home.z).toFixed(2);
  expect(out.bat.coneFlew > out.cone.flew * 1.3, `the bat sends a cone farther than a jab (${out.bat.coneFlew} against ${out.cone.flew})`);
  // A loose prop (one of those a car can knock about) is knocked about by it too.
  const prop = c.loose.find((t) => t.look === 'crate' || t.look === 'bin');
  h.placePlayer(prop.prop.home[0], prop.prop.home[2] + 6);
  run(30);
  face(prop, 1.1);
  const from = [prop.x, prop.z];
  let fastest = 0;
  run(120, [0], () => (fastest = Math.max(fastest, Math.hypot(...prop.prop.body.velocity))));
  out.loose = { kind: prop.look, last: c.stats.last, moved: +Math.hypot(prop.x - from[0], prop.z - from[1]).toFixed(2), fastest: +fastest.toFixed(1) };
  expect(out.loose.moved > 0.5 && fastest > 2, `a loose ${prop.look} hit with the bat is sent off (${out.loose.moved} m)`);

  // 1 / 2 / 3: the fists and the two weapons; a third weapon takes the place of the one in hand.
  c.select(0);
  expect(w.held === null && c.combo.move === null, 'key 1 is the fists');
  c.select(1);
  expect(w.held === 'sword', 'key 2 is the first weapon carried');
  fetch('sling');
  out.sling = { slots: w.inventory.slots.join(), held: w.held, left: w.pickups.filter((p) => !p.site && p.live).map((p) => p.id).join() };
  expect(w.held === 'sling' && out.sling.slots === 'sling,bat' && out.sling.left === 'sword', `the sling replaces the sword, which is left on the ground (${out.sling.slots}; ${out.sling.left})`);

  // The slingshot, not aimed and tapped: a pellet that flies flat to the dummy 7 m away, and a miss that comes down.
  face(dummy, 7);
  h.cam.yaw = Math.PI;
  const landed = w.stats.landed;
  let apex = -Infinity;
  let start = null;
  let flight = 0;
  rock = 0;
  run(90, [0], () => {
    if (w.pellets.activeCount > 0) {
      const y = w.pellets.pool.positions[1];
      if (start === null) start = y;
      apex = Math.max(apex, y);
      flight++;
    }
    rock = Math.max(rock, dummy.reaction.totalDeflectionRad);
  });
  Object.assign(out.sling, { shots: w.stats.shots, landed: w.stats.landed - landed, rise: +(apex - start).toFixed(2), frames: flight, rocked: +rock.toFixed(2) });
  expect(w.stats.shots === 1 && w.stats.landed === landed + 1 && rock > 0.03, `a pellet strikes the dummy it was aimed at (${JSON.stringify(out.sling)})`);
  expect(apex - start < 0.15 && flight >= 6 && flight < 20, `it flies flat and fast: up ${apex - start} m over ${flight} frames`);
  // Away from everything: it leaves upward, comes down and is gone.
  h.placePlayer(-7, 15);
  run(3);
  const p0 = [h.player.x, h.player.z];
  // A heading with 14 m of open ground and nothing to aim at (the pellet may meet a wall farther on).
  const open = (yaw) => {
    for (let d = 0.5; d <= 14; d += 0.5) if (h.collision.blocked(p0[0] + Math.sin(yaw) * d, p0[1] + Math.cos(yaw) * d, 0.3)) return false;
    return !c.list.some((t) => {
      const d = Math.hypot(t.x - p0[0], t.z - p0[1]);
      return t.live && d < 24 && Math.abs(Math.atan2(Math.sin(Math.atan2(t.x - p0[0], t.z - p0[1]) - yaw), Math.cos(Math.atan2(t.x - p0[0], t.z - p0[1]) - yaw))) < 0.5;
    });
  };
  const heading = [...Array(24).keys()].map((k) => (k / 24) * Math.PI * 2).find(open);
  expect(heading !== undefined, 'found open ground to shoot across');
  h.player.yaw = heading || 0;
  h.cam.yaw = h.player.yaw;
  let far = 0;
  let down = 0;
  run(150, [0], () => {
    if (w.pellets.activeCount === 0) return;
    const q = w.pellets.pool.positions;
    far = Math.max(far, Math.hypot(q[0] - p0[0], q[2] - p0[1]));
    down = Math.min(down, w.pellets.pool.velocities[1]);
  });
  out.sling.carry = +far.toFixed(1);
  expect(w.stats.shots === 2 && w.pellets.activeCount === 0 && far > 8 && far < 45, `a shot at nothing flies off, meets the ground or a wall, and is gone (${far} m, ${down} m/s)`);

  // Q puts down what is in hand; it lies there to be picked up again.
  h.placePlayer(-24, 43);
  run(3);
  const put = c.drop();
  run(3);
  out.drop = { put, held: w.held, slots: w.inventory.slots.join(), near: w.near() && w.near().id, button: text('btn-mount') };
  expect(put === 'sling' && w.held === null && out.drop.near === 'sling' && out.drop.button === '捡弹弓', `Q puts the sling down in reach (${JSON.stringify(out.drop)})`);
  // The same through the real keys: E picks up, 1 / 2 / 3 choose, Q puts down and only then turns the view.
  const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
  const tap = (code) => {
    key('keydown', code);
    run(2);
    key('keyup', code);
  };
  tap('KeyE');
  expect(w.held === 'sling' && w.inventory.slots.join() === 'sling,bat', `the E key takes it up again (${w.inventory.slots})`);
  tap('Digit1');
  expect(w.held === null, 'the 1 key is the fists');
  tap('Digit3');
  expect(w.held === 'bat', 'the 3 key is the second weapon');
  tap('Digit2');
  expect(w.held === 'sling', 'the 2 key is the first weapon');
  const view = h.cam.yaw;
  key('keydown', 'KeyQ');
  run(20);
  key('keyup', 'KeyQ');
  expect(w.held === null && h.cam.yaw === view, 'the Q key puts the weapon down without turning the view');
  key('keydown', 'KeyQ');
  run(20);
  key('keyup', 'KeyQ');
  expect(h.cam.yaw !== view, 'with empty hands Q turns the view as before');
  tap('KeyE');
  expect(w.held === 'sling', 'and it is picked up once more');
  run(60 * 21);
  expect(lying('sword').live && lying('bat').live && lying('sling').live, 'weapons taken from their places are put out again');

  // Not on foot: no blows.
  const blows = c.stats.blows;
  h.placePlayer(h.bike.state.x + 0.8, h.bike.state.z);
  run(2);
  h.toggleMount();
  run(30, [5]);
  expect(h.mount.mode === 'bike' && c.stats.blows === blows, 'no punching from the saddle');
  const slingInHand = h.player.hero.joints.Hand_R.children.find((e) => e.name === 'Held_sling');
  expect(!slingInHand.isActive && !document.getElementById('arms').classList.contains('on'), 'the weapon and its HUD row are put away on the bicycle');
  // Back on foot, so that whatever the boot check does next starts from there.
  run(40);
  h.toggleMount();
  run(90);
  expect(h.mount.mode === 'foot', 'off the bicycle again');
  out.backend = h.backend;
  return out;
})()
