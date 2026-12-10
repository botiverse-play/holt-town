import test from 'node:test';
import assert from 'node:assert/strict';
import { createFilterCycle } from '../src/logic/photo.js';

test('cycles through every filter and back to none', () => {
  const c = createFilterCycle(['a', 'b', 'c']);
  assert.equal(c.current, null);
  assert.deepEqual([c.next(), c.next(), c.next(), c.next(), c.next()], ['a', 'b', 'c', null, 'a']);
  assert.equal(c.reset(), null);
});
