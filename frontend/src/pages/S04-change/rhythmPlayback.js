export const RHYTHM_DURATION_SEC = 6;

export function createRhythmBeats(leftSec, rightSec) {
  if (
    ![leftSec, rightSec].every((value) => Number.isFinite(value) && value > 0)
  )
    return [];
  const cycle = leftSec + rightSec;
  const beats = [];
  for (let index = 0; index * cycle < RHYTHM_DURATION_SEC; index++) {
    const at = index * cycle;
    beats.push({ side: 'left', at });
    if (at + leftSec < RHYTHM_DURATION_SEC)
      beats.push({ side: 'right', at: at + leftSec });
  }
  return beats;
}

export function getActiveRhythmBeat(beats, elapsed) {
  return beats.findLastIndex((beat) => beat.at <= elapsed);
}
