import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyFoot, nextFoot, pressureLevel } from './livePressure.js';

test('raw pressure maps to the five existing color levels', () => {
  assert.equal(pressureLevel(0), 0);
  assert.equal(pressureLevel(2000), 3);
  assert.equal(pressureLevel(4095), 5);
});

test('center of pressure mirrors across feet and trail resets on the next landing', () => {
  const sample = (heel, forefootOuter, forefootInner) => ({ pressure: { heel, forefootOuter, forefootInner } });
  const left = nextFoot(emptyFoot(), sample(0, 0, 3000), 'left');
  const right = nextFoot(emptyFoot(), sample(0, 0, 3000), 'right');
  assert.equal(left.contact, true);
  assert.ok(left.dot[0] > right.dot[0]);
  const moved = nextFoot(left, sample(3000, 0, 0), 'left');
  assert.equal(moved.trail.length, 2);
  const lifted = nextFoot(moved, sample(0, 0, 0), 'left');
  assert.equal(lifted.contact, false);
  assert.equal(lifted.dot, null);
  assert.equal(nextFoot(lifted, sample(3000, 0, 0), 'left').trail.length, 1);
});

test('one connected foot updates all three sensors and becomes lifted at zero pressure', () => {
  const left = emptyFoot();
  const right = nextFoot(emptyFoot(), {
    pressure: { heel: 2000, forefootOuter: 3000, forefootInner: 1000 },
  }, 'right');
  assert.equal(left.contact, false);
  assert.equal(right.contact, true);
  assert.deepEqual(right.levels, { heel: 3, forefootOuter: 4, forefootInner: 2 });
  const lifted = nextFoot(right, {
    pressure: { heel: 0, forefootOuter: 0, forefootInner: 0 },
  }, 'right');
  assert.equal(lifted.contact, false);
  assert.deepEqual(lifted.levels, { heel: 0, forefootOuter: 0, forefootInner: 0 });
});
