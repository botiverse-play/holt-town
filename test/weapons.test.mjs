// Weapons: what is carried and held, what lies in reach, the slingshot's arc, and the weapon moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAINS, MOVES, PROPS, damageCrate, durationOf, impactOf, meleeHits, tossVelocity, windupOf } from '../src/logic/combat.js';
import { ACTION_KEYS } from '../src/logic/input.js';
import {
  CARRY_SLOTS, FISTS, PICKUP_REACH, WEAPONS, carry, chainOf, createInventory, cycleSlot, dropHeld, flyPellet, heldWeapon, insideCollider,
  launchVelocity, looseKick, nearestPickup, pickUp, selectSlot, shotOf, shotTarget, solidAt,
} from '../src/logic/weapons.js';

const DEG = Math.PI / 180;

test('every weapon has a chain of moves, and the fists keep theirs', () => {
  assert.deepEqual(Object.keys(WEAPONS).sort(), ['bat', 'sling', 'sword']);
  for (const w of [FISTS, ...Object.values(WEAPONS)]) {
    assert.ok(w.label);
    assert.ok(CHAINS[w.chain].length > 0, `${w.chain} has moves`);
    for (const id of CHAINS[w.chain]) assert.ok(MOVES[id], `${w.chain}: ${id} is a move`);
  }
  assert.deepEqual(CHAINS.fists, ['jab', 'hook', 'kick']);
  // Only the slingshot throws something.
  assert.ok(CHAINS.sling.every((id) => MOVES[id].ranged) && WEAPONS.sling.ranged);
  for (const chain of ['fists', 'sword', 'bat']) assert.ok(CHAINS[chain].every((id) => !MOVES[id].ranged));
});

test('the sword is quick and long, the bat slow, wide and heavy', () => {
  const best = (chain, key) => Math.max(...CHAINS[chain].map((id) => MOVES[id][key]));
  const least = (chain, key) => Math.min(...CHAINS[chain].map((id) => MOVES[id][key]));
  // Both outreach the fists.
  assert.ok(least('sword', 'reach') > best('fists', 'reach'));
  assert.ok(least('bat', 'reach') > best('fists', 'reach'));
  // The bat sweeps wider and lands harder than the sword; the sword's blows come sooner.
  assert.ok(least('bat', 'arc') > best('sword', 'arc'));
  assert.ok(least('bat', 'power') > best('sword', 'power'));
  assert.ok(windupOf(MOVES.slash) < windupOf(MOVES.swing));
  assert.ok(durationOf(MOVES.slash) < durationOf(MOVES.swing));
  // More knockback: the same cone leaves faster, and a crate breaks in fewer blows than the fists need.
  const fist = tossVelocity(1, 0, impactOf(MOVES.jab, {}).power, [0, 0, 0]);
  const bat = tossVelocity(1, 0, impactOf(MOVES.swing, {}).power, [0, 0, 0]);
  assert.ok(bat[0] > fist[0] * 1.5 && bat[1] > fist[1]);
  const crate = { strength: PROPS.crate.hits };
  assert.equal(damageCrate(crate, MOVES.swing.power), false);
  assert.equal(damageCrate(crate, MOVES.smash.power), true);
});

test('the bat reaches things at its sides that a sword slash passes', () => {
  const beside = [{ x: 1.3, y: 0, z: 0.1, r: 0.3, live: true }];
  const out = [];
  assert.equal(meleeHits(0, 0, 0, 0, MOVES.swing, beside, out), 1);
  assert.equal(meleeHits(0, 0, 0, 0, MOVES.slash, beside, out), 0);
  const ahead = [{ x: 0, y: 0, z: 1.9, r: 0.3, live: true }];
  assert.equal(meleeHits(0, 0, 0, 0, MOVES.slash, ahead, out), 1);
  assert.equal(meleeHits(0, 0, 0, 0, MOVES.jab, ahead, out), 0);
});

test('keys 1, 2 and 3 are the three places', () => {
  assert.equal(ACTION_KEYS.Digit1, 'slot1');
  assert.equal(ACTION_KEYS.Digit2, 'slot2');
  assert.equal(ACTION_KEYS.Digit3, 'slot3');
  assert.equal(CARRY_SLOTS, 2);
});

test('picking up: into a free place, in hand at once, one of a kind', () => {
  const inv = createInventory();
  assert.equal(heldWeapon(inv), null);
  assert.equal(chainOf(inv), 'fists');
  assert.deepEqual(pickUp(inv, 'bat'), { taken: true, dropped: null });
  assert.equal(heldWeapon(inv), 'bat');
  assert.equal(chainOf(inv), 'bat');
  // A second bat is left lying; something that is not a weapon is not picked up.
  assert.equal(pickUp(inv, 'bat').taken, false);
  assert.equal(pickUp(inv, 'spoon').taken, false);
  assert.deepEqual(pickUp(inv, 'sword'), { taken: true, dropped: null });
  assert.deepEqual(inv.slots, ['bat', 'sword']);
  assert.equal(heldWeapon(inv), 'sword');
});

test('picking up with both places full swaps with what is in hand', () => {
  const inv = createInventory();
  pickUp(inv, 'bat');
  pickUp(inv, 'sword');
  assert.deepEqual(pickUp(inv, 'sling'), { taken: true, dropped: 'sword' });
  assert.deepEqual(inv.slots, ['bat', 'sling']);
  assert.equal(heldWeapon(inv), 'sling');
  // With the fists up it is the first place that gives way.
  selectSlot(inv, 0);
  assert.deepEqual(pickUp(inv, 'sword'), { taken: true, dropped: 'bat' });
  assert.deepEqual(inv.slots, ['sword', 'sling']);
  assert.equal(heldWeapon(inv), 'sword');
});

test('switching: an empty place cannot be chosen, and one button goes round', () => {
  const inv = createInventory();
  assert.equal(selectSlot(inv, 1), false);
  assert.equal(selectSlot(inv, 0), false); // already the fists
  assert.equal(cycleSlot(inv), false); // nothing to go round
  pickUp(inv, 'sling');
  assert.equal(selectSlot(inv, 0), true);
  assert.equal(heldWeapon(inv), null);
  assert.equal(selectSlot(inv, 2), false);
  assert.equal(selectSlot(inv, 7), false);
  assert.equal(selectSlot(inv, -1), false);
  assert.equal(selectSlot(inv, 1), true);
  assert.equal(heldWeapon(inv), 'sling');
  pickUp(inv, 'bat');
  const seen = [];
  for (let k = 0; k < 6; k++) {
    assert.equal(cycleSlot(inv), true);
    seen.push(heldWeapon(inv));
  }
  assert.deepEqual(seen, [null, 'sling', 'bat', null, 'sling', 'bat']);
  // With only the second place filled the round skips the empty first one.
  selectSlot(inv, 1);
  dropHeld(inv);
  assert.deepEqual(inv.slots, [null, 'bat']);
  assert.equal(cycleSlot(inv), true);
  assert.equal(heldWeapon(inv), 'bat');
});

test('dropping empties the hand and the place', () => {
  const inv = createInventory();
  assert.equal(dropHeld(inv), null);
  pickUp(inv, 'sword');
  pickUp(inv, 'bat');
  assert.equal(dropHeld(inv), 'bat');
  assert.equal(heldWeapon(inv), null);
  assert.deepEqual(inv.slots, ['sword', null]);
  assert.equal(dropHeld(inv), null); // the fists cannot be put down
  // The freed place takes the next thing picked up.
  pickUp(inv, 'sling');
  assert.deepEqual(inv.slots, ['sword', 'sling']);
});

test('the nearest pickup in reach is offered, but not one already carried or already taken', () => {
  const pickups = [
    { id: 'sword', x: 1, z: 0, live: true },
    { id: 'bat', x: 0.4, z: 0, live: true },
    { id: 'sling', x: 0.1, z: 0, live: false },
    { id: 'sling', x: 9, z: 9, live: true },
  ];
  const inv = createInventory();
  assert.equal(nearestPickup(pickups, 0, 0, inv), 1);
  pickUp(inv, 'bat');
  assert.equal(nearestPickup(pickups, 0, 0, inv), 0);
  pickUp(inv, 'sword');
  assert.equal(nearestPickup(pickups, 0, 0, inv), -1);
  assert.equal(nearestPickup(pickups, 9, 9 - PICKUP_REACH + 0.01, inv), 3);
  assert.equal(nearestPickup(pickups, 9, 9 - PICKUP_REACH - 0.01, inv), -1);
  assert.equal(nearestPickup(pickups, 0, 0), 1); // without an inventory: just the nearest
});

test('a quick shot at nothing leaves along the heading just above level, and comes down within sight', () => {
  const R = WEAPONS.sling.ranged;
  const { speed, reach } = shotOf(0);
  const v = launchVelocity(90 * DEG, R.elevation, speed, [0, 0, 0]);
  assert.ok(Math.abs(Math.hypot(...v) - speed) < 1e-9);
  assert.ok(v[0] > 0 && Math.abs(v[2]) < 1e-9 && v[1] > 0);
  assert.ok(R.elevation < 5 * DEG, 'nearly level: the pellet flies flat');
  const far = carry(speed, R.elevation, R, -1.2);
  assert.ok(far > reach && far < 45, `it lands ${far} m off`);
  // Fully drawn it carries farther; and a shot never outlives its lifetime in the air.
  assert.ok(carry(shotOf(1).speed, R.elevation, R, -1.2) > far + 15);
  assert.ok(flyPellet(Math.cos(R.elevation) * shotOf(1).speed, Math.sin(R.elevation) * shotOf(1).speed, R, { floor: -1.2 }).time < R.life);
});

test('a shot is meant for the thing closest to dead ahead, within range and cone', () => {
  const R = WEAPONS.sling.ranged;
  const targets = [
    { x: 3, z: 8, r: 0.3, live: true }, // off to the right
    { x: 0.4, z: 12, r: 0.3, live: true }, // nearly dead ahead, farther
    { x: 0, z: 5, r: 0.3, live: false }, // dead ahead but broken
    { x: 0, z: R.range + 3, r: 0.3, live: true }, // too far
    { x: 0, z: -4, r: 0.3, live: true }, // behind
  ];
  assert.equal(shotTarget(0, 0, 0, targets, R.range, R.cone), 1);
  assert.equal(shotTarget(0, 0, Math.atan2(3, 8), targets, R.range, R.cone), 0);
  assert.equal(shotTarget(0, 0, Math.PI, targets, R.range, R.cone), 4);
  assert.equal(shotTarget(0, 0, -90 * DEG, targets, R.range, R.cone), -1);
  // Something wide and close counts by its edge, not its centre; something underfoot is not aimed at.
  assert.equal(shotTarget(0, 0, 0, [{ x: 0.9, z: 2, r: 0.6, live: true }], R.range, R.cone), 0);
  assert.equal(shotTarget(0, 0, 0, [{ x: 0.9, z: 2, r: 0.05, live: true }], R.range, R.cone), -1);
  assert.equal(shotTarget(0, 0, 0, [{ x: 0, z: 0.3, r: 0.3, live: true }], R.range, R.cone), -1);
});

test('what stops a pellet: a wall at any height, a low thing only below its top', () => {
  const wall = { kind: 'box', x: 0, z: 5, hx: 3, hz: 0.2, yaw: 0 };
  const turned = { kind: 'box', x: 10, z: 0, hx: 3, hz: 0.2, yaw: 90 * DEG };
  const car = { kind: 'circle', x: -6, z: 0, r: 1, top: 1.4 };
  const pier = { kind: 'box', x: 0, z: -20, hx: 2, hz: 6, yaw: 0, deck: 0.6 };
  assert.ok(insideCollider(wall, 2.9, 5.1));
  assert.ok(!insideCollider(wall, 2.9, 5.3));
  // Turned a quarter, the long side runs along Z.
  assert.ok(insideCollider(turned, 10.1, 2.8));
  assert.ok(!insideCollider(turned, 12, 0));
  assert.ok(insideCollider(car, -6.9, 0));
  assert.ok(!insideCollider(car, -7.1, 0));
  const all = [wall, turned, car, pier];
  assert.equal(solidAt(all, 0, 30, 5), wall);
  assert.equal(solidAt(all, -6, 1.2, 0), car);
  assert.equal(solidAt(all, -6, 1.6, 0), null); // over the roof
  assert.equal(solidAt(all, 0, 0.9, -20), null); // over the deck
  assert.equal(solidAt(all, 0, 0.3, -20), pier);
  assert.equal(solidAt(all, 40, 1, 40), null);
  // Something that says where its underside is (a tail boom, a thing in the air) is solid only from there up.
  const boom = { kind: 'box', x: 60, z: 0, hx: 0.2, hz: 1.5, yaw: 0, bottom: 1.3, top: 1.7 };
  assert.equal(solidAt([boom], 60, 1.5, 0), boom);
  assert.equal(solidAt([boom], 60, 0.8, 0), null);
  assert.equal(solidAt([boom], 60, 1.9, 0), null);
});

test('a blow on a loose prop: light things fly, heavy ones are shoved, harder blows send both farther', () => {
  const cone = looseKick(2.5, 1, 0, 1, [0, 0, 0]);
  const crate = looseKick(14, 1, 0, 1, [0, 0, 0]);
  assert.equal(cone[0], 0);
  assert.ok(cone[2] > crate[2] * 1.8 && cone[1] > crate[1]);
  assert.ok(crate[2] > 1 && crate[1] > 0.5, 'a full crate still moves');
  const batted = looseKick(14, MOVES.smash.power, 0, 1, [0, 0, 0]);
  assert.ok(batted[2] > crate[2] * 1.8);
  // Capped: nothing leaves at a silly speed however hard the blow or light the thing.
  const most = looseKick(0.01, 99, 1, 0, [0, 0, 0]);
  assert.ok(most[0] < 12 && most[1] < 6);
});
