import assert from 'node:assert/strict';
import test from 'node:test';
import { createRhythmBeats, getActiveRhythmBeat } from './rhythmPlayback.js';

test('착지 시간 경계에서 발과 박자가 동시에 전환하고 6초 범위를 지킨다', () => {
  const before = createRhythmBeats(0.61, 0.63);
  const after = createRhythmBeats(0.85, 0.87);
  assert.equal(before.length, 10);
  assert.equal(after.length, 7);
  assert.deepEqual(before.slice(0, 3), [
    { side: 'left', at: 0 },
    { side: 'right', at: 0.61 },
    { side: 'left', at: 1.24 },
  ]);
  assert.equal(getActiveRhythmBeat(before, 0.609), 0);
  assert.equal(getActiveRhythmBeat(before, 0.61), 1);
  assert.equal(getActiveRhythmBeat(before, 1.24), 2);
  assert.equal(getActiveRhythmBeat(after, 0.84), 0);
  assert.equal(getActiveRhythmBeat(after, 0.85), 1);
  assert.ok([...before, ...after].every((beat) => beat.at >= 0 && beat.at < 6));
  assert.deepEqual(createRhythmBeats(null, 0.6), []);
  assert.deepEqual(createRhythmBeats(0, 0.6), []);
  assert.deepEqual(createRhythmBeats(NaN, 0.6), []);
});

test('서버 박자 간격으로 양발을 교대하고 누락된 간격은 재생하지 않는다', () => {
  const beats = createRhythmBeats(0.61, 0.63, 0.75);
  assert.deepEqual(beats.slice(0, 3), [
    { side: 'left', at: 0 },
    { side: 'right', at: 0.75 },
    { side: 'left', at: 1.5 },
  ]);
  assert.equal(beats.at(-1).at, 5.25);
  assert.deepEqual(createRhythmBeats(0.61, 0.63, null), []);
});
