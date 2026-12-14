import test from 'node:test';
import assert from 'node:assert/strict';
import { getDrumSongs, saveDrumResult } from './drum.js';

test('곡 기록과 순차 해제: 초기·중단·실패·성공·최고 기록·재진입', () => {
  const data = new Map();
  const original = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const finish = (songId, hits, completed) => saveDrumResult({ phase: 'result', songId, hits, completed });
  try {
    let songs = getDrumSongs();
    assert.deepEqual(songs.map((s) => s.locked), [false, true, true]);
    assert.equal(songs[0].description, '');
    assert.equal(songs[1].description, '잠김 · 고양이 춤 성공 시 열림');
    finish('jangdan', 99, true);
    assert.equal(getDrumSongs()[1].hasRecord, false);
    finish('march', 5, false);
    assert.equal(getDrumSongs()[1].locked, true);
    finish('march', 0, true);
    assert.equal(getDrumSongs()[1].locked, true);
    finish('march', 4, true);
    songs = getDrumSongs();
    assert.equal(songs[0].description, '지난번 최고 5회');
    assert.equal(songs[1].locked, false);
    assert.equal(songs[1].description, '');
    assert.equal(songs[2].locked, true);
    finish('jangdan', 21, true);
    finish('jangdan', 10, true);
    songs = getDrumSongs();
    assert.equal(songs[1].description, '지난번 최고 21회');
    assert.equal(songs[2].locked, false);
    assert.equal(songs[2].description, '');
    finish('disco', 8, true);
    assert.equal(getDrumSongs()[2].description, '지난번 최고 8회');
  } finally {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  }
});
