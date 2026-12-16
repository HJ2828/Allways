import { makeChunk } from './csv.js';
import { seoulDate } from './dates.js';

// 받은 샘플을 모아 1초(또는 100개)마다 저장소에 한 묶음으로 넘깁니다.
// 날짜가 바뀌는 지점(서울 자정)에서는 묶음을 나눕니다.
export function createRecorder({
  store,
  getMeta,
  maxSamples = 100,
  intervalMs = 1000,
}) {
  const pending = { left: [], right: [] };
  let timer = null;

  function flushSide(side) {
    const list = pending[side];
    if (!list.length) return Promise.resolve();
    pending[side] = [];
    const meta = getMeta();
    const byDate = new Map();
    for (const s of list) {
      const date = seoulDate(s.tsMs);
      if (!byDate.has(date)) byDate.set(date, []);
      byDate.get(date).push(s);
    }
    return Promise.all(
      [...byDate].map(([date, samples]) =>
        store.putChunk(makeChunk(samples, { ...meta, date })),
      ),
    ).catch(() => {
      // 저장 실패가 화면·수신을 멈추지 않게 합니다. (저장 공간 부족 등)
    });
  }

  const flush = () => Promise.all([flushSide('left'), flushSide('right')]);

  return {
    add(side, samples) {
      const list = pending[side];
      if (!list) return;
      list.push(...samples);
      if (list.length >= maxSamples) flushSide(side);
      timer ??= setInterval(flush, intervalMs);
    },
    flush,
    stop() {
      clearInterval(timer);
      timer = null;
      return flush();
    },
  };
}
