import assert from 'node:assert/strict';
import test from 'node:test';
import { addPedal } from './cyclingRun.js';

test('left and right landings count as two pedals; repeated same foot is ignored', () => {
  const initial = { pedals: 0, todayPedals: 0, lastFoot: null };
  assert.equal(addPedal(initial, 'right'), initial);
  const left = addPedal(initial, 'left');
  assert.equal(left.pedals, 1);
  assert.equal(addPedal(left, 'left'), left);
  const right = addPedal(left, 'right');
  assert.equal(right.pedals, 2);
  assert.equal(right.todayPedals, 2);
  assert.equal(addPedal(right, 'right'), right);
});
