import test from 'node:test';
import assert from 'node:assert/strict';
import { drumMock } from '../../mocks/drum.js';
import {
  advance,
  bpmAt,
  canUnlockDisco,
  createNotes,
  createRun,
  hit,
  stopRun,
  viewState,
} from './drumRun.js';
import {
  isDiscoUnlocked,
  loadDrumRun,
  saveDrumRun,
  unlockDisco,
} from './drumProgress.js';

const song = {
  ...drumMock.songs[0],
  chart: null,
  audioUrl: null,
  durationMs: undefined,
};
const game = { ...drumMock, songs: [song, ...drumMock.songs.slice(1)] };
const playing = () => ({ ...createRun(game, song, () => 0), phase: 'playing' });
test('랜덤 노트는 1분 범위에서 한 번 생성되고 좌우가 바뀔 수 있다', () => {
  let i = 0;
  const notes = createNotes(game, song, () => i++ % 2);
  assert.equal(notes[0].atMs, game.approachMs);
  assert.deepEqual(
    notes.slice(0, 2).map((note) => note.side),
    ['left', 'right'],
  );
  assert.equal(notes.length > 50, true);
  assert.equal(
    notes.every((note) => note.atMs + game.hitWindowMs < game.durationMs),
    true,
  );
  assert.equal(new Set(notes.map((note) => note.id)).size, notes.length);
});
test('향후 정해진 박자표를 주면 랜덤 생성 대신 해당 박자표를 사용한다', () => {
  const chart = [{ atMs: 1000, side: 'right' }];
  assert.equal(
    createNotes(game, { ...song, chart }, () => {
      throw Error('random must not run');
    })[0].side,
    'right',
  );
});
test('카운트다운 중 입력은 점수를 주지 않는다', () => {
  const s = createRun(game, song);
  assert.equal(hit(game, song, s, 'left', 2000), s);
  assert.equal(s.countdownElapsedMs, 0);
});
test('정확한 방향키와 노트 도착 시점이 일치할 때만 성공한다', () => {
  const firstOnly = () => ({ ...playing(), notes: [{ id: 0, side: 'left', atMs: 2000, result: null }] });
  assert.equal(hit(game, song, firstOnly(), 'right', 2000).hits, 0);
  assert.equal(hit(game, song, firstOnly(), 'left', 1499).hits, 0);
  assert.equal(hit(game, song, firstOnly(), 'left', 1500).hits, 1);
  assert.equal(hit(game, song, firstOnly(), 'left', 2500).hits, 1);
  assert.equal(hit(game, song, firstOnly(), 'left', 2501).hits, 0);
});
test('같은 노트는 중복 입력해도 한 번만 성공한다', () => {
  const s = hit(game, song, playing(), 'left', 2000);
  assert.equal(hit(game, song, s, 'left', 2010).hits, 1);
});
test('놓침은 감점이나 게임오버 없이 콤보만 0으로 바꾼다', () => {
  const s = advance(game, song, hit(game, song, playing(), 'left', 2000), 3600);
  assert.equal(s.hits, 1);
  assert.equal(s.combo, 0);
  assert.equal(s.bestCombo, 1);
  assert.equal(s.phase, 'playing');
  assert.equal(viewState(s), 'miss');
  assert.equal(
    advance(game, song, s, 3700).notes.filter((note) => note.result === 'miss')
      .length,
    1,
  );
});
test('성공 10콤보의 킥 입력은 킥 콤보 상태를 만든다', () => {
  let s = {
    ...playing(),
    combo: 9,
    bestCombo: 9,
    notes: [{ id: 0, side: 'right', atMs: 2000, result: null }],
  };
  s = hit(game, song, s, 'right', 2000);
  assert.equal(s.combo, 10);
  assert.equal(viewState(s), 'kick-combo');
});
test('20초마다 BPM이 5 올라가고 노트 간격도 줄어든다', () => {
  assert.equal(bpmAt(game, song, 19999), 60);
  assert.equal(bpmAt(game, song, 20000), 65);
  assert.equal(bpmAt(game, song, 40000), 70);
  const notes = createNotes(game, song);
  const later = notes.findIndex((note) => note.atMs >= 40000);
  assert.equal(notes[later + 1].atMs - notes[later].atMs < 1000, true);
  assert.equal(viewState(advance(game, song, playing(), 20000)), 'tempo-up');
});
test('연주 60초가 지나야 완주 결과로 전환한다', () => {
  assert.equal(advance(game, song, playing(), 59999).phase, 'playing');
  const result = advance(game, song, playing(), 60000);
  assert.equal(result.phase, 'result');
  assert.equal(result.completed, true);
  assert.equal(hit(game, song, result, 'left', 61000), result);
});
test('중도 그만하기는 결과를 보여주되 완주로 기록하지 않는다', () => {
  const s = stopRun(playing());
  assert.equal(s.phase, 'result');
  assert.equal(s.completed, false);
  assert.equal(canUnlockDisco({ ...s, songId: 'jangdan', hits: 10 }), false);
});
test('디스코는 장단 완주 + 1회 이상 성공에만 열린다', () => {
  assert.equal(
    canUnlockDisco({ songId: 'jangdan', completed: true, hits: 1 }),
    true,
  );
  assert.equal(
    canUnlockDisco({ songId: 'jangdan', completed: true, hits: 0 }),
    false,
  );
  assert.equal(
    canUnlockDisco({ songId: 'march', completed: true, hits: 10 }),
    false,
  );
});
test('진행 저장/복원, 종료시 삭제, 잘못된 저장 데이터 방어', () => {
  const data = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  const s = hit(game, song, playing(), 'left', 2000);
  saveDrumRun(s);
  assert.deepEqual(loadDrumRun(game), s);
  saveDrumRun(stopRun(s));
  assert.equal(loadDrumRun(game), null);
  saveDrumRun({ ...s, elapsedMs: 'bad' });
  assert.equal(loadDrumRun(game), null);
  saveDrumRun({ ...s, notes: [{ side: 'bad' }] });
  assert.equal(loadDrumRun(game), null);
  unlockDisco();
  assert.equal(isDiscoUnlocked(), true);
  delete globalThis.sessionStorage;
});
