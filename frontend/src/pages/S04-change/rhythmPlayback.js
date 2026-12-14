export const RHYTHM_DURATION_SEC = 6;

export function createRhythmBeats(leftSec, rightSec, beatIntervalSec) {
  if (beatIntervalSec !== undefined) {
    if (!Number.isFinite(beatIntervalSec) || beatIntervalSec <= 0) return [];
    return Array.from(
      { length: Math.ceil(RHYTHM_DURATION_SEC / beatIntervalSec) },
      (_, index) => ({
        side: index % 2 ? 'right' : 'left',
        at: index * beatIntervalSec,
      }),
    );
  }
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
