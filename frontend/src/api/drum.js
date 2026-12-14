import { drumMock } from '../mocks/drum.js';
import { respond } from './respond.js';

/** @returns {Promise<import('./types.js').DrumGame>} */
export function getDrumGame() {
  return respond({ ...drumMock, songs: getDrumSongs() });
}

const RECORDS_KEY = 'allways:drum-song-records:v1';

function readSongRecords() {
  try {
    const saved = JSON.parse(localStorage.getItem(RECORDS_KEY));
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch { return {}; }
}

export function getDrumSongs() {
  const records = readSongRecords();
  return drumMock.songs.map((song, index) => {
    const record = records[song.id];
    const hasRecord = Number.isSafeInteger(record?.bestHits) && record.bestHits >= 0;
    const previous = drumMock.songs[index - 1];
    const locked = Boolean(previous && records[previous.id]?.cleared !== true);
    return {
      ...song,
      locked,
      previousHits: hasRecord ? record.bestHits : 0,
      hasRecord,
      description: locked
        ? `잠김 · ${previous.title} 성공 시 열림`
        : hasRecord ? `지난번 최고 ${record.bestHits}회` : '',
    };
  });
}

export function saveDrumResult(run) {
  if (run?.phase !== 'result' || !Number.isSafeInteger(run.hits) || run.hits < 0) return;
  const song = getDrumSongs().find((item) => item.id === run.songId);
  if (!song || song.locked) return;
  const records = readSongRecords();
  records[song.id] = {
    bestHits: Math.max(song.previousHits, run.hits),
    cleared: records[song.id]?.cleared === true || (run.completed === true && run.hits > 0),
  };
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch { /* 저장 불가 시에도 결과 화면은 표시합니다. */ }
  saveLastDrumHits(run.hits);
}

export function getLastDrumHits() {
  try {
    const saved = JSON.parse(localStorage.getItem('allways:drum-last-hits'));
    if (Number.isSafeInteger(saved) && saved >= 0) return saved;
  } catch { /* 저장소를 사용할 수 없으면 초기 기록을 사용합니다. */ }
  return 0;
}

export function saveLastDrumHits(hits) {
  if (!Number.isSafeInteger(hits) || hits < 0) return;
  try {
    localStorage.setItem('allways:drum-last-hits', JSON.stringify(hits));
  } catch { /* 저장 불가 시에도 게임은 계속합니다. */ }
}
