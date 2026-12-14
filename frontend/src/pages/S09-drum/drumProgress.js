const KEY = 'allways:drum-run:v2'; // 실제 음원·노트 연결 전의 랜덤 판은 복원하지 않습니다.
const UNLOCK = 'allways:drum-disco:v1';

export function loadDrumRun(game) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    const song = game.songs.find((item) => item.id === saved?.songId);
    if (!song || !['countdown', 'playing'].includes(saved.phase)) return null;
    if (
      ![
        'elapsedMs',
        'countdownElapsedMs',
        'hits',
        'combo',
        'bestCombo',
        'fastestBpm',
      ].every((key) => Number.isFinite(saved[key]) && saved[key] >= 0)
    )
      return null;
    if (
      saved.elapsedMs >= (song.durationMs ?? game.durationMs) ||
      saved.countdownElapsedMs > game.countdownMs
    )
      return null;
    if (
      !Array.isArray(saved.notes) ||
      saved.notes.length > 300 ||
      !saved.notes.every(
        (note) =>
          Number.isInteger(note.id) &&
          Number.isFinite(note.atMs) &&
          ['left', 'right'].includes(note.side) &&
          [null, 'hit', 'miss'].includes(note.result),
      )
    )
      return null;
    return saved;
  } catch {
    return null;
  }
}

export function saveDrumRun(run) {
  try {
    if (['countdown', 'playing'].includes(run?.phase))
      sessionStorage.setItem(KEY, JSON.stringify(run));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* 저장소 사용 불가 시 현재 판은 계속 진행합니다. */
  }
}

export function isDiscoUnlocked() {
  try {
    return sessionStorage.getItem(UNLOCK) === 'true';
  } catch {
    return false;
  }
}
export function unlockDisco() {
  try {
    sessionStorage.setItem(UNLOCK, 'true');
  } catch {
    /* 현재 화면의 상태로도 해제합니다. */
  }
}
