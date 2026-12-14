import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  advanceWebpClock,
  compositeWebpFrame,
  frameAsWebp,
  frameIndexAt,
  parseWebpAnimation,
} from './ieumiWebpAnimation.js';

const directory = new URL('../assets/character/webp/', import.meta.url);
const files = readdirSync(directory)
  .filter((name) => name.endsWith('.webp'))
  .sort();
const durations = [
  1500, 4000, 2400, 3500, 1800, 1500, 1800, 2400, 2000, 1600, 1600, 2500, 2500,
  4567, 5567, 2800, 7400, 7400, 1600, 2600, 2600, 2500,
];

test('all 22 supplied animations retain timing, canvas and alpha frame chunks', () => {
  assert.equal(files.length, 22);
  for (const [index, name] of files.entries()) {
    const animation = parseWebpAnimation(
      readFileSync(new URL(name, directory)),
    );
    assert.equal(animation.width, 720);
    assert.equal(animation.height, 720);
    assert.equal(animation.durationMs, durations[index]);
    assert.ok(animation.frames.length > 1);
    assert.equal(
      frameIndexAt(animation.frames, animation.durationMs),
      animation.frames.length - 1,
    );
    for (const frame of animation.frames) {
      const bytes = frameAsWebp(frame);
      assert.equal(Buffer.from(bytes.subarray(8, 16)).toString(), 'WEBPVP8X');
      assert.equal(
        new DataView(bytes.buffer).getUint32(4, true),
        bytes.length - 8,
      );
      assert.equal(bytes[20], 0x10); // alpha present, not animated
      assert.ok(frame.data.length > 0);
    }
  }
});

test('invalid and truncated animation data is rejected for PNG fallback', () => {
  assert.throws(() => parseWebpAnimation(new Uint8Array(12)));
  const bytes = readFileSync(new URL(files[0], directory));
  assert.throws(() => parseWebpAnimation(bytes.subarray(0, bytes.length - 10)));
});

test('frame lookup follows original variable duration boundaries', () => {
  const frames = [{ endMs: 50 }, { endMs: 150 }, { endMs: 180 }];
  assert.equal(frameIndexAt(frames, 0), 0);
  assert.equal(frameIndexAt(frames, 49), 0);
  assert.equal(frameIndexAt(frames, 50), 1);
  assert.equal(frameIndexAt(frames, 150), 2);
  assert.equal(frameIndexAt(frames, 180), 2);
});

test('once playback finishes, loop playback wraps and pause retains its position', () => {
  assert.deepEqual(advanceWebpClock(1450, 100, 1500, { loop: false }), {
    timeMs: 1500,
    ended: true,
  });
  assert.deepEqual(advanceWebpClock(1450, 100, 1500, { loop: true }), {
    timeMs: 50,
    ended: false,
  });
  assert.deepEqual(advanceWebpClock(700, 1000, 1500, { paused: true }), {
    timeMs: 700,
    ended: false,
  });
});

test('holdAt freezes the pose until released and reverse reaches frame zero', () => {
  const held = advanceWebpClock(1100, 200, 2600, { holdAt: 1.2 });
  assert.deepEqual(held, { timeMs: 1200, ended: false });
  assert.deepEqual(
    advanceWebpClock(held.timeMs, 500, 2600, { holdAt: 1.2 }),
    held,
  );
  assert.deepEqual(advanceWebpClock(held.timeMs, 500, 2600, {}), {
    timeMs: 1700,
    ended: false,
  });
  assert.deepEqual(
    advanceWebpClock(1600, 400, 1600, { reverse: true, reverseRate: 2 }),
    { timeMs: 800, ended: false },
  );
  assert.deepEqual(
    advanceWebpClock(800, 500, 1600, { reverse: true, reverseRate: 2 }),
    { timeMs: 0, ended: false },
  );
});

test('frame disposal and replace clear old alpha pixels before compositing', () => {
  const calls = [];
  const context = {
    clearRect: (...args) => calls.push(['clear', ...args]),
    drawImage: (...args) => calls.push(['draw', ...args]),
  };
  const frame = { x: 20, y: 30, width: 40, height: 50, blend: false };
  compositeWebpFrame(context, frame, 'image', {
    x: 1,
    y: 2,
    width: 3,
    height: 4,
    dispose: true,
  });
  assert.deepEqual(calls, [
    ['clear', 1, 2, 3, 4],
    ['clear', 20, 30, 40, 50],
    ['draw', 'image', 20, 30],
  ]);
  calls.length = 0;
  compositeWebpFrame(context, { ...frame, blend: true }, 'image', {
    dispose: false,
  });
  assert.deepEqual(calls, [['draw', 'image', 20, 30]]);
});
