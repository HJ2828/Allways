import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceHold, REEL_IDLE_LIMIT_MS } from './holdClock.js';
import { catchFish } from './fishingRun.js';

const start = () => ({ elapsed: 0, remaining: REEL_IDLE_LIMIT_MS });

test('idle consumes only the remaining time and clamps at zero', () => {
  const clock = advanceHold(start(), false, 5100, 2000);
  assert.deepEqual(clock, { elapsed: 0, remaining: 0 });
  assert.equal(advanceHold(clock, true, 2000, 2000), clock);
});

test('holding advances progress without spending the countdown', () => {
  assert.deepEqual(advanceHold(start(), true, 1000, 2000), {
    elapsed: 1000,
    remaining: 5000,
  });
});

test('release shrinks progress with time and resume grows it without refilling time', () => {
  let clock = advanceHold(start(), true, 800, 2000);
  clock = advanceHold(clock, false, 4200, 2000);
  assert.deepEqual(clock, { elapsed: 128, remaining: 800 });
  clock = advanceHold(clock, true, 1872, 2000);
  assert.deepEqual(clock, { elapsed: 2000, remaining: 800 });
  assert.equal(advanceHold(clock, false, 10000, 2000), clock);
});

test('progress reaches zero exactly when the remaining time expires', () => {
  const clock = advanceHold({ elapsed: 1500, remaining: 1000 }, false, 1000, 2000);
  assert.deepEqual(clock, { elapsed: 0, remaining: 0 });
});

test('idle decay is independent of animation frame size', () => {
  const initial = { elapsed: 1500, remaining: 5000 };
  const single = advanceHold(initial, false, 2000, 2000);
  let frames = initial;
  for (let i = 0; i < 20; i += 1) frames = advanceHold(frames, false, 100, 2000);
  assert.ok(Math.abs(single.elapsed - frames.elapsed) < 0.000001);
  assert.equal(single.remaining, frames.remaining);
});

test('other phases retain unlimited idle time', () => {
  assert.deepEqual(
    advanceHold({ elapsed: 700, remaining: Infinity }, false, 10000, 2000),
    {
      elapsed: 700,
      remaining: Infinity,
    },
  );
});

test('catch after a miss keeps the existing collection and records', () => {
  const game = {
    fish: [{ id: 'one' }, { id: 'two' }],
    catchOrder: ['one', 'two'],
  };
  const run = {
    foundFishIds: ['one'],
    catches: [{ fishId: 'one' }],
    missedCount: 1,
  };
  const result = catchFish(game, run);
  assert.equal(result.run.missedCount, 1);
  assert.deepEqual(result.run.foundFishIds, ['one', 'two']);
  assert.equal(result.run.catches.length, 2);
  assert.equal(run.catches.length, 1);
});
