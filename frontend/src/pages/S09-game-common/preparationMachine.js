export const RULES = Object.freeze({
  hold: 3000,
  repetitions: 3,
  beatPeriod: 3000,
  beatWindow: 2000,
  beatTolerance: 200,
});

// Keyboard release was the prototype's completion signal. A real foot lands
// after it lifts, so swap BLE step-2 events before entering the same machine.
export function measurementInputType(step, type, source) {
  if (step !== 2 || source !== 'ble') return type;
  return type === 'press' ? 'release' : 'press';
}

// 원 표시, 소리, 키 입력이 모두 같은 시간/크기 기준을 사용합니다.
export function getBeat(elapsed) {
  const phase = Math.max(0, elapsed) % RULES.beatPeriod;
  const growing = phase < RULES.beatWindow;
  const holdEnd = RULES.beatWindow + RULES.beatTolerance;
  const scale = growing ? phase / RULES.beatWindow : phase <= holdEnd ? 1 : 0;
  return {
    cycle: Math.floor(Math.max(0, elapsed) / RULES.beatPeriod),
    growing,
    scale,
    canHit: Math.abs(phase - RULES.beatWindow) <= RULES.beatTolerance,
    cueDue: phase >= RULES.beatWindow && phase <= holdEnd,
  };
}

export function createMeasurement(step, now = 0) {
  return {
    step,
    status: 'active',
    count: 0,
    started: now,
    held: [],
    holdSince: null,
    armed: null,
    cycle: 0,
    hitCycle: -1,
    elapsed: 0,
    holdElapsed: 0,
  };
}

// DOM과 독립적인 상태 전이. 입력이 없어도 실패하지 않고 기다립니다.
export function measure(previous, event, now) {
  if (previous.status !== 'active') return previous;
  const s = {
    ...previous,
    held: [...previous.held],
    elapsed: now - previous.started,
  };
  if (s.step === 1) {
    if (s.holdSince !== null && now - s.holdSince >= RULES.hold)
      return { ...s, status: 'success', holdElapsed: RULES.hold };
  }
  if (s.step === 3) {
    s.cycle = Math.floor(s.elapsed / RULES.beatPeriod);
  }
  if (event.type === 'reset') {
    s.held = [];
    s.armed = null;
    s.holdSince = null;
    s.holdElapsed = 0;
  }
  if (event.type === 'press' && !s.held.includes(event.side)) {
    s.held.push(event.side);
    if (s.armed === null) s.armed = event.side;
    if (s.step === 3 && s.hitCycle !== s.cycle && getBeat(s.elapsed).canHit) {
      s.count += 1;
      s.hitCycle = s.cycle;
    }
  }
  if (event.type === 'release' && s.held.includes(event.side)) {
    s.held = s.held.filter((side) => side !== event.side);
    if (s.armed === event.side) {
      s.armed = null;
      if (s.step === 2) {
        s.count += 1;
      }
    }
  }
  if (s.step === 1) {
    if (s.held.length === 2) s.holdSince ??= now;
    else {
      s.holdSince = null;
    }
    s.holdElapsed = s.holdSince === null ? 0 : now - s.holdSince;
  }
  if (s.count >= RULES.repetitions) s.status = 'success';
  return s;
}
