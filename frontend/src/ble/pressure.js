import { PRESSURE_LEVELS, R_OHM, SATURATED_ADC, STEP_RULES } from './config.js';
import { toG } from './decoder.js';
import { createStepDetector } from './steps.js';

// ── G_max: 채널별 전도도 기준값 ─────────────────────────────────────────────
// "내 걸음 만들기"(S-12) 보정이 끝나면 setCalibrationGMax 로 넘겨 받습니다.
// [확인 필요] S-12 보정 결과를 넘겨 주는 곳은 아직 없습니다. 그동안은 지금까지 받은 최대값을 임시로 씁니다.
let calibrated = null;
const running = { H: 0, M1: 0, M5: 0 };

export function setCalibrationGMax(gmax) {
  calibrated =
    gmax && gmax.H > 0 && gmax.M1 > 0 && gmax.M5 > 0 ? { ...gmax } : null;
}

export function observeGMax(samples, r = R_OHM) {
  for (const s of samples) {
    if (!s.p) continue;
    running.H = Math.max(running.H, toG(s.p[0], r.H));
    running.M1 = Math.max(running.M1, toG(s.p[1], r.M1));
    running.M5 = Math.max(running.M5, toG(s.p[2], r.M5));
  }
}

export function getGMax() {
  if (calibrated) return calibrated;
  return running.H > 0 && running.M1 > 0 && running.M5 > 0
    ? { ...running }
    : null;
}

export function resetGMaxForTest() {
  calibrated = null;
  running.H = running.M1 = running.M5 = 0;
}

// ── 0~5 단계 ─────────────────────────────────────────────────────────────────
// p = G / G_max 를 0.2 단위로 나눕니다. 0은 닿지 않음, 1~5는 <InsoleMap>의 눌림 단계입니다.
// [확인 필요] 0.2 단위는 걸음 테스트 뒤 확정합니다.
export function pressureLevel(g, gmax) {
  if (!(g > 0) || !(gmax > 0)) return 0;
  const p = Math.min(1, g / gmax);
  return Math.min(
    PRESSURE_LEVELS,
    Math.max(1, Math.ceil(p * PRESSURE_LEVELS - 1e-9)),
  );
}

const groupOf = (s, r) => [
  toG(s.p[0], r.H),
  toG(s.p[1], r.M1),
  toG(s.p[2], r.M5),
];

// 직전에 끝난 한 걸음(발이 닿은 구간)을 걸음 판정(steps.js, 움직이는 기준선)으로 찾아
// [뒤꿈치, 바깥 앞발, 안쪽 앞발] 단계 프레임으로 줄입니다. 디딘 시간이 정상 범위(STEP_RULES.stanceMs)인 걸음만 씁니다.
// 돌려주는 값은 api/pressureDemo.js 의 PressureDemo 와 같은 모양입니다. 없으면 null.
export function lastStance(samples, gmax, { frames = 7, r = R_OHM } = {}) {
  if (!gmax || !samples.length) return null;
  const detector = createStepDetector(samples[0].side, { r });
  const steps = [...detector.push(samples, 0), ...detector.interrupt()]; // 진행 중인 걸음은 liftAt 이 없어 제외됨
  const [lo, hi] = STEP_RULES.stanceMs;
  const last = steps.findLast(
    (s) => s.liftAt != null && s.stanceMs >= lo && s.stanceMs <= hi,
  );
  if (!last) return null;
  const found = samples.filter(
    (s) => s.p && s.tsMs >= last.contactAt && s.tsMs <= last.liftAt,
  );
  if (found.length < 3) return null;

  const stanceMs = last.stanceMs;
  const out = [];
  for (let k = 0; k < frames; k++) {
    const a = Math.floor((k * found.length) / frames);
    const b = Math.max(a + 1, Math.floor(((k + 1) * found.length) / frames));
    const mean = [0, 0, 0];
    const part = found.slice(a, b);
    for (const s of part)
      groupOf(s, r).forEach((g, c) => (mean[c] += g / part.length));
    out.push([
      pressureLevel(mean[0], gmax.H), // 뒤꿈치
      pressureLevel(mean[2], gmax.M5), // 바깥 앞발
      pressureLevel(mean[1], gmax.M1), // 안쪽 앞발
    ]);
  }
  out.push([0, 0, 0]); // 발이 떨어진 마지막 프레임
  // 시연과 같은 비율(접지 3200ms : 한 주기 5000ms)로 양발 한 주기를 잡습니다.
  return { cycleMs: Math.round(stanceMs / 0.64), stanceMs, frames: out };
}

export const isSaturated = (samples, channel) =>
  samples.some((s) => s.p && s.p[channel] >= SATURATED_ADC);
