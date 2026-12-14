import test from 'node:test';
import assert from 'node:assert/strict';
import { activeFeedbacks, createRun, hit, advance } from './drumRun.js';
import { enableDrumAudio, playDrumSound } from './drumAudio.js';

const game = { durationMs: 10000, hitWindowMs: 280, tempoChangeMs: 20000 };
const song = {
  id: 'test',
  bpm: 60,
  chart: [
    { atMs: 2000, side: 'left' },
    { atMs: 2000, side: 'right' },
  ],
};

test('동시 입력은 순서와 관계없이 양발 점수·콤보·효과를 모두 유지한다', () => {
  for (const sides of [
    ['left', 'right'],
    ['right', 'left'],
  ]) {
    let run = { ...createRun(game, song), phase: 'playing' };
    run = hit(game, song, run, sides[0], 2000);
    run = hit(game, song, run, sides[1], 2001);
    assert.equal(run.hits, 2);
    assert.equal(run.combo, 2);
    assert.equal(run.bestCombo, 2);
    assert.deepEqual(
      run.notes.map((note) => note.result),
      ['hit', 'hit'],
    );
    assert.deepEqual(
      activeFeedbacks(run)
        .map((f) => f.side)
        .sort(),
      ['left', 'right'],
    );
    assert.equal(hit(game, song, run, sides[0], 2002).hits, 2);
    assert.deepEqual(activeFeedbacks(advance(game, song, run, 2700)), []);
  }
});

test('하이햇과 킥은 함께 소리를 내고 킥에는 중고역 타격음이 추가된다', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const voices = [];
  const param = () => ({
    setValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  class AudioContext {
    state = 'running';
    currentTime = 1;
    destination = {};
    resume() {
      return Promise.resolve();
    }
    createOscillator() {
      const voice = {
        frequency: param(),
        connect() {},
        disconnect() {},
        start() {
          voice.started = true;
        },
        stop() {},
      };
      voices.push(voice);
      return voice;
    }
    createGain() {
      return { gain: param(), connect() {}, disconnect() {} };
    }
  }
  globalThis.window = { AudioContext };
  globalThis.document = { hidden: false };
  try {
    enableDrumAudio();
    playDrumSound('left');
    playDrumSound('right');
    assert.equal(voices.length, 3);
    assert.ok(voices.every((voice) => voice.started));
    assert.deepEqual(
      voices.map((voice) => voice.type),
      ['triangle', 'sine', 'triangle'],
    );
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  }
});
