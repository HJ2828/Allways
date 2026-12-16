// 끌어올리기에서 입력하지 않은 시간만 소모합니다. 다른 단계는 제한이 없습니다.
export const REEL_IDLE_LIMIT_MS = 8000;

export function advanceHold(clock, holding, delta, duration) {
  if (clock.elapsed >= duration || clock.remaining <= 0) return clock;
  const step = Math.max(0, delta);
  if (holding) {
    return { ...clock, elapsed: Math.min(duration, clock.elapsed + step) };
  }
  const remaining = Math.max(0, clock.remaining - step);
  return {
    elapsed: Number.isFinite(clock.remaining)
      ? clock.elapsed * (remaining / clock.remaining)
      : clock.elapsed,
    remaining,
  };
}
