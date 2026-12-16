import { LIVE_WINDOW_MS } from './config.js';

// 메모리에는 최근 windowMs(기본 10초)만 둡니다 (NFR-DV-003). 오래된 것은 저장소(IndexedDB)에만 남습니다.
export function createLiveBuffer(windowMs = LIVE_WINDOW_MS) {
  const bySide = { left: [], right: [] };
  return {
    push(side, samples) {
      const list = bySide[side];
      if (!list || !samples.length) return;
      for (const s of samples) list.push(s);
      const limit = samples[samples.length - 1].tsMs - windowMs;
      let cut = 0;
      while (cut < list.length && list[cut].tsMs < limit) cut++;
      if (cut) list.splice(0, cut);
    },
    recent(side) {
      return bySide[side] ? bySide[side].slice() : [];
    },
    clear() {
      bySide.left.length = 0;
      bySide.right.length = 0;
    },
  };
}
