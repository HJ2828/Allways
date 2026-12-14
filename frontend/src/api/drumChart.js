// time은 음원 시작 기준 절대 초입니다. offset을 다시 더하지 않습니다.
export function toDrumChart(data) {
  if (!Array.isArray(data?.notes) || data.notes.length === 0) {
    throw new Error('드럼 노트가 없습니다.');
  }
  return data.notes
    .map((note) => {
      if (
        !Number.isFinite(note.time) ||
        note.time < 0 ||
        ![0, 1].includes(note.lane)
      ) {
        throw new Error('드럼 노트의 시각 또는 발 위치가 올바르지 않습니다.');
      }
      return {
        atMs: Math.round(note.time * 1000),
        side: note.lane === 0 ? 'left' : 'right',
      };
    })
    .sort((a, b) => a.atMs - b.atMs);
}
