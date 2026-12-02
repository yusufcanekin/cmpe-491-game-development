import {test} from 'node:test';
import assert from 'node:assert/strict';
import {swipeTarget} from '../public/src/swipe.js';

test('a tap or small finger jitter does not trigger a swap', () => {
  assert.equal(swipeTarget(24, 5, 2, 48), null);
  assert.equal(swipeTarget(24, 10, 0, 32), null);
});
test('drag chooses one neighbor on its dominant axis, even for long drags', () => {
  assert.equal(swipeTarget(24, 30, 4, 48), 25);
  assert.equal(swipeTarget(24, -30, 4, 48), 23);
  assert.equal(swipeTarget(24, 2, 30, 48), 31);
  assert.equal(swipeTarget(24, 2, -300, 48), 17);
});
test('dragging outwards at an edge never wraps to a different row', () => {
  assert.equal(swipeTarget(6, 30, 0, 48), null);
  assert.equal(swipeTarget(7, -30, 0, 48), null);
  assert.equal(swipeTarget(0, 0, -30, 48), null);
  assert.equal(swipeTarget(48, 0, 30, 48), null);
});
