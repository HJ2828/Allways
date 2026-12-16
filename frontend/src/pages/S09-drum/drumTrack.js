import { enableDrumAudio } from './drumAudio.js';

const buffers = new Map();

// AudioContext.currentTime 하나를 음원과 노트 판정의 공통 시계로 사용합니다.
export function createTrackPlayer(context, buffer) {
  let source = null;
  let offsetMs = 0;
  let startedAt = 0;
  const durationMs = buffer.duration * 1000;
  const currentMs = () =>
    Math.min(
      durationMs,
      offsetMs + (source ? (context.currentTime - startedAt) * 1000 : 0),
    );
  const pause = () => {
    offsetMs = currentMs();
    if (source) {
      source.stop();
      source.disconnect();
      source = null;
    }
  };
  return {
    durationMs,
    currentMs,
    pause,
    play(fromMs = offsetMs) {
      pause();
      offsetMs = Math.max(0, Math.min(fromMs, durationMs));
      if (offsetMs >= durationMs) return;
      source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      startedAt = context.currentTime;
      source.start(0, offsetMs / 1000);
    },
  };
}

export async function prepareDrumTrack(url) {
  const context = enableDrumAudio();
  if (!context) throw new Error('이 브라우저에서는 노래를 재생할 수 없어요.');
  await context.resume();
  if (!buffers.has(url)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const pending = fetch(url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('음원 요청 실패');
        return response.arrayBuffer();
      })
      .then((data) => context.decodeAudioData(data))
      .finally(() => clearTimeout(timeout));
    buffers.set(url, pending);
  }
  try {
    return createTrackPlayer(context, await buffers.get(url));
  } catch {
    buffers.delete(url);
    throw new Error('노래를 불러오지 못했어요. 다시 선택해 주세요.');
  }
}
