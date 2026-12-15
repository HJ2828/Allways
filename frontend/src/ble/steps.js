import { CONTACT_ADC, R_OHM, STEP_RULES } from './config.js';
import { toG } from './decoder.js';

// 걸음 판정 (FR-AD-304). 발마다 따로 하나씩 만듭니다.
//   닿음   세 채널 중 하나라도 adc > 300
//   떨어짐 세 채널 전도도 합이 그 걸음 봉우리의 50% 아래
//   착지   H가 M1·M5보다 먼저 300을 넘으면 heel, 앞발이 먼저면 forefoot, 20ms 이내면 unclear
// 떨어진 뒤에는 세 채널이 모두 300 이하로 내려와야 다음 닿음을 받습니다. [확인 필요]
// 한 걸음은 같은 발의 다음 닿음이 와야(swing·stride를 알 수 있어서) 확정됩니다.
//
// 돌려주는 걸음: { side:'L'|'R', stepNo, contactAt(UTC ms), stanceMs, swingMs, strideMs, strikeType,
//   peak:{h,m1,m5} (최대 전도도 µS), sum:{h,m1,m5} (닿은 동안 전도도 합, 샘플마다 더함), isValid }
export function createStepDetector(
  side,
  { rules = STEP_RULES, r = R_OHM } = {},
) {
  const sideCode = side === 'left' || side === 'L' ? 'L' : 'R';
  let stepNo = 0;
  let cur = null; // 닿아 있는 걸음
  let pending = null; // 떨어졌고 다음 닿음을 기다리는 걸음
  let armed = true; // 세 채널이 모두 떨어져 있었음 → 다음 닿음을 받을 수 있음
  let carryLoss = false;
  const done = [];

  const finish = (step, nextContactAt) => {
    const stride =
      nextContactAt == null ? null : Math.round(nextContactAt - step.contactAt);
    const swing =
      nextContactAt == null || step.liftAt == null
        ? null
        : Math.round(nextContactAt - step.liftAt);
    const stance =
      step.liftAt == null ? null : Math.round(step.liftAt - step.contactAt);
    const tFore = Math.min(step.first.m1, step.first.m5);
    let strikeType = 'unclear';
    if (Number.isFinite(step.first.h) || Number.isFinite(tFore)) {
      const diff = tFore - step.first.h; // 앞발이 늦을수록 양수, 한쪽만 닿았으면 ±Infinity
      if (Math.abs(diff) > rules.strikeEqualMs)
        strikeType = diff > 0 ? 'heel' : 'forefoot';
    }
    const inRange = (v, [lo, hi]) => v != null && v >= lo && v <= hi;
    done.push({
      side: sideCode,
      stepNo: step.stepNo,
      contactAt: Math.round(step.contactAt),
      stanceMs: stance,
      swingMs: swing != null && swing >= 0 ? swing : null,
      strideMs: stride != null && stride >= 1 ? stride : null,
      strikeType,
      peak: { ...step.peak },
      sum: { ...step.sum },
      isValid:
        !step.loss &&
        inRange(stance, rules.stanceMs) &&
        inRange(stride, rules.strideMs),
    });
  };

  const start = (s) => {
    cur = {
      stepNo: ++stepNo,
      contactAt: s.tsMs,
      liftAt: null,
      loss: carryLoss,
      peakSum: 0,
      peak: { h: 0, m1: 0, m5: 0 },
      sum: { h: 0, m1: 0, m5: 0 },
      first: { h: Infinity, m1: Infinity, m5: Infinity },
    };
    if (pending) {
      finish(pending, s.tsMs);
      pending = null;
    }
    armed = false;
    return cur;
  };

  function push(samples, lost = 0) {
    if (lost > 0) {
      if (cur) cur.loss = true;
      if (pending) pending.loss = true;
      carryLoss = true; // 이 묶음 안에서 새로 시작하는 걸음도 유실 영향을 받음
    }
    for (const s of samples) {
      if (!s.p) continue; // 압력이 없는 클립 샘플
      const touching = s.p.some((v) => v > CONTACT_ADC);
      const g = [toG(s.p[0], r.H), toG(s.p[1], r.M1), toG(s.p[2], r.M5)];
      const total = g[0] + g[1] + g[2];
      if (!cur) {
        if (!touching) {
          armed = true;
        } else if (armed) {
          start(s);
        } else continue;
      }
      if (!cur) continue;
      // 걸음 안: 채널별 첫 돌파 시각, 봉우리, 합계
      const keys = ['h', 'm1', 'm5'];
      keys.forEach((k, i) => {
        if (s.p[i] > CONTACT_ADC && cur.first[k] === Infinity)
          cur.first[k] = s.tsMs;
        cur.peak[k] = Math.max(cur.peak[k], g[i]);
        cur.sum[k] += g[i];
      });
      cur.peakSum = Math.max(cur.peakSum, total);
      if (total < cur.peakSum * rules.liftRatio) {
        cur.liftAt = s.tsMs;
        pending = cur;
        cur = null;
        armed = !touching;
      }
    }
    carryLoss = false;
    return drain();
  }

  const drain = () => done.splice(0);

  // 연결이 끊기거나 재연결로 흐름이 끊길 때: 진행 중인 걸음을 무효로 확정합니다.
  function interrupt() {
    if (cur) {
      cur.loss = true;
      finish(cur, null);
      cur = null;
    }
    if (pending) {
      pending.loss = true;
      finish(pending, null);
      pending = null;
    }
    armed = false;
    return drain();
  }

  return { push, interrupt };
}
