import test from 'node:test';
import assert from 'node:assert/strict';
import { drumMock as game } from '../../mocks/drum.js';
import { toDrumChart } from '../../api/drumChart.js';
import { advance, createRun, hit } from './drumRun.js';
import { createTrackPlayer } from './drumTrack.js';
import { loadDrumRun, saveDrumRun } from './drumProgress.js';

test('사용자 노트의 절대 시각·좌우·동시 입력을 보존한다', () => {
  assert.deepEqual(
    toDrumChart({
      offset: 2,
      notes: [
        { time: 2, lane: 0 },
        { time: 2, lane: 1 },
      ],
    }),
    [
      { atMs: 2000, side: 'left' },
      { atMs: 2000, side: 'right' },
    ],
  );
  assert.throws(() => toDrumChart({ notes: [{ time: NaN, lane: 0 }] }));
  assert.throws(() => toDrumChart({ notes: [{ time: 1, lane: 2 }] }));
  assert.deepEqual(
    game.songs.map((s) => s.chart.length),
    [32, 53, 254],
  );
  assert.deepEqual(
    game.songs.map((s) => s.chart[0].atMs),
    [3363, 2142, 2026],
  );
});

test('모든 곡은 실제 노트로 판정하고 곡별 종료 시각까지 연주한다', () => {
  for (const song of game.songs) {
    let run = {
      ...createRun(game, song, () => {
        throw Error('랜덤 사용 금지');
      }),
      phase: 'playing',
    };
    for (const note of song.chart)
      run = hit(game, song, run, note.side, note.atMs);
    assert.equal(run.hits, song.chart.length);
    assert.equal(
      advance(game, song, run, song.durationMs - 1).phase,
      'playing',
    );
    assert.equal(advance(game, song, run, song.durationMs).completed, true);
  }
});

test('음원 시계는 멈춤·복귀·재시작·곡 끝에서 정확한 재생 위치를 제공한다', () => {
  const starts = [];
  let stops = 0;
  const context = {
    currentTime: 10,
    destination: {},
    createBufferSource: () => ({
      connect() {},
      disconnect() {},
      stop() {
        stops++;
      },
      start(when, offset) {
        starts.push([when, offset]);
      },
    }),
  };
  const player = createTrackPlayer(context, { duration: 125.6 });
  player.play(2000);
  context.currentTime = 13;
  assert.equal(player.currentMs(), 5000);
  player.pause();
  context.currentTime = 30;
  assert.equal(player.currentMs(), 5000);
  player.play();
  context.currentTime = 31;
  assert.equal(player.currentMs(), 6000);
  player.play(0);
  assert.equal(player.currentMs(), 0);
  context.currentTime = 200;
  assert.equal(player.currentMs(), 125600);
  player.pause();
  assert.equal(stops, 3);
  assert.deepEqual(starts, [
    [0, 2],
    [0, 5],
    [0, 0],
  ]);
});

test('1분이 넘은 쿵짝 트로트 진행도 복원한다', () => {
  const data = new Map();
  const original = globalThis.sessionStorage;
  globalThis.sessionStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  try {
    const run = {
      ...createRun(game, game.songs[2]),
      phase: 'playing',
      elapsedMs: 90000,
    };
    saveDrumRun(run);
    assert.deepEqual(loadDrumRun(game), run);
  } finally {
    if (original === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = original;
  }
});
