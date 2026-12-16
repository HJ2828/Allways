import { R_OHM, STEP_RULES } from './config.js';
import { toG } from './decoder.js';

// 걸음 판정 (FR-AD-304). 발마다 따로 하나씩 만듭니다.
//
// 고정된 adc 기준(300)은 실제 인솔에서 발을 들어도 깔창 눌림 때문에 값이 남아 걸음을 거의 못 나눕니다.
// 그래서 움직이는 기준선을 씁니다. 모두 실시간(지나간 샘플만)으로 계산합니다.
//   Gs   = 세 채널 전도도 합
//   base = 최근 baseWindowMs 동안 Gs 최솟값, peak = 최근 peakWindowMs 동안 Gs 최댓값
//   닿음   Gs > base + onRatio  × (peak − base)
//   떨어짐 Gs < base + offRatio × (peak − base)
//   peak − base 가 minSwingUs 보다 작으면(가만히 서 있음·앉음) 새 걸음으로 세지 않음
//   회전 센서: 닿음을 인정하기 전에, 직전 떨어짐 이후(없으면 최근 gyroLookbackMs)의 회전 크기 √(gx²+gy²+gz²) 최댓값이
//   minSwingGyroDps 이상일 때만 걸음으로 셈 (제자리 체중 이동·앉았다 일어서기는 압력만 흔들리고 발이 거의 안 돌아감)
// 착지 유형: 채널마다 자기 바닥값을 기준으로 켜짐 시각을 보고(바닥값이 높은 채널 때문에 한쪽으로 쏠리지 않게),
// 뒤꿈치가 앞쪽보다 equalMs 보다 먼저면 heel, 반대면 forefoot, 그 사이는 unclear. 방식은 STEP_RULES.strikeMethod 로 고릅니다.
//   'recent3s'(기본): 최근 3초 범위(peak − base)의 onRatio(30%)를 넘는 때, equalMs = strikeEqualMs(20ms)
//   'median10': 최근 10걸음 채널별 봉우리 중앙값의 strikeMedianOnRatio(20%)를 넘는 때, equalMs = strikeMedianEqualMs(30ms)
// 유효 걸음: 디딘 시간이 범위 안이고(주기를 모르는 마지막 걸음 포함, 그때 stride 는 비움), 샘플 결손이 짧음
//   (연속 maxLossRunSamples 이하이고 걸음 전체 maxLossTotalSamples 이하).
// 기준값은 모두 config.js 의 STEP_RULES ([확인 필요]).
//
// 한 걸음은 같은 발의 다음 닿음이 와야(swing·stride를 알 수 있어서) 확정됩니다.
// 돌려주는 걸음: { side:'L'|'R', stepNo, contactAt(UTC ms), liftAt(UTC ms, 서버에는 보내지 않음), stanceMs, swingMs, strideMs, strikeType,
//   peak:{h,m1,m5} (최대 전도도 µS), sum:{h,m1,m5} (닿은 동안 전도도 합, 샘플마다 더함), isValid }

// 시간 창 안의 최솟값/최댓값을 샘플마다 O(1)에 가깝게 구하는 도구
function slidingExtreme(windowMs, better) {
  const q = []; // [t, v], v가 better 순서로 이어짐
  let head = 0;
  return {
    push(t, v) {
      while (q.length > head && !better(q[q.length - 1][1], v)) q.pop();
      q.push([t, v]);
      while (q[head][0] < t - windowMs) head++;
      if (head > 256) {
        q.splice(0, head);
        head = 0;
      }
      return q[head][1];
    },
    value: () => (q.length > head ? q[head][1] : null),
  };
}
const median = (list) => {
  const v = [...list].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const lower = (a, b) => a < b; // 최솟값용: 새 값이 더 작아야 앞 값을 밀어냄
const higher = (a, b) => a > b;

export function createStepDetector(
  side,
  { rules = STEP_RULES, r = R_OHM } = {},
) {
  const sideCode = side === 'left' || side === 'L' ? 'L' : 'R';
  const KEYS = ['h', 'm1', 'm5'];
  const ohm = [r.H, r.M1, r.M5];
  const total = {
    base: slidingExtreme(rules.baseWindowMs, lower),
    peak: slidingExtreme(rules.peakWindowMs, higher),
  };
  const chan = KEYS.map(() => ({
    base: slidingExtreme(rules.baseWindowMs, lower),
    peak: slidingExtreme(rules.peakWindowMs, higher),
    onSince: null, // 이 채널이 켜진(자기 기준선 위로 올라간) 시각
  }));
  let firstAt = null; // 첫 샘플 시각 (워밍업 계산용)
  let stepNo = 0;
  let cur = null; // 닿아 있는 걸음
  let pending = null; // 떨어졌고 다음 닿음을 기다리는 걸음
  const median10 = rules.strikeMethod === 'median10';
  let carryLoss = 0; // 이번 묶음에서 빠진 샘플 수 (이 묶음 안에서 새로 시작하는 걸음도 영향을 받음)
  const peakHistory = KEYS.map(() => []); // 채널별 최근 걸음 봉우리 (착지 유형 기준)
  const gyroRecent = slidingExtreme(rules.gyroLookbackMs, higher);
  let gyroSinceLift = null; // 직전 떨어짐 이후 회전 크기 최댓값 (떨어짐이 아직 없으면 null)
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
    const equalMs =
      rules.strikeMethod === 'median10'
        ? rules.strikeMedianEqualMs
        : rules.strikeEqualMs;
    let strikeType = 'unclear';
    if (Number.isFinite(step.first.h) || Number.isFinite(tFore)) {
      const diff = tFore - step.first.h; // 앞발이 늦을수록 양수, 한쪽만 닿았으면 ±Infinity
      if (Math.abs(diff) > equalMs) strikeType = diff > 0 ? 'heel' : 'forefoot';
    }
    const inRange = (v, [lo, hi]) => v != null && v >= lo && v <= hi;
    // 짧은 결손은 허용: 연속 maxLossRunSamples 이하, 걸음 전체 maxLossTotalSamples 이하
    const lossOk =
      step.lossTotal <= rules.maxLossTotalSamples &&
      step.lossRun <= rules.maxLossRunSamples;
    done.push({
      side: sideCode,
      stepNo: step.stepNo,
      contactAt: Math.round(step.contactAt),
      liftAt: step.liftAt == null ? null : Math.round(step.liftAt),
      stanceMs: stance,
      swingMs: swing != null && swing >= 0 ? swing : null,
      strideMs: stride != null && stride >= 1 ? stride : null,
      strikeType,
      peak: { ...step.peak },
      sum: { ...step.sum },
      // 마지막 걸음처럼 다음 닿음이 없어 주기를 모르는 걸음(stride 비어 있음)도 디딘 시간이 범위 안이면 유효
      isValid:
        lossOk &&
        inRange(stance, rules.stanceMs) &&
        (stride == null || inRange(stride, rules.strideMs)),
    });
  };

  const start = (t, onSince) => {
    cur = {
      stepNo: ++stepNo,
      contactAt: t,
      liftAt: null,
      lossTotal: carryLoss,
      lossRun: carryLoss,
      peak: { h: 0, m1: 0, m5: 0 },
      sum: { h: 0, m1: 0, m5: 0 },
      first: { h: Infinity, m1: Infinity, m5: Infinity },
    };
    // 이미 켜져 있던 채널은 켜진 시각을 첫 닿음으로 (너무 오래된 것은 발 닿음 시각으로 제한)
    KEYS.forEach((k, i) => {
      if (onSince[i] != null)
        cur.first[k] = Math.max(onSince[i], t - rules.strikeLookbackMs);
    });
    if (pending) {
      finish(pending, t);
      pending = null;
    }
  };

  function push(samples, lost = 0) {
    if (lost > 0) {
      for (const step of [cur, pending]) {
        if (!step) continue;
        step.lossTotal += lost;
        step.lossRun = Math.max(step.lossRun, lost);
      }
      carryLoss = lost;
    }
    for (const s of samples) {
      if (!s.p) continue; // 압력이 없는 클립 샘플
      const t = s.tsMs;
      firstAt ??= t;
      // 회전 크기 (gyr 가 없는 샘플은 0으로 봄)
      const w = s.gyr ? Math.hypot(s.gyr[0], s.gyr[1], s.gyr[2]) : 0;
      const gyroRecentMax = gyroRecent.push(t, w);
      if (gyroSinceLift != null && w > gyroSinceLift) gyroSinceLift = w;
      const g = s.p.map((adc, i) => toG(adc, ohm[i]));
      const gs = g[0] + g[1] + g[2];
      const base = total.base.push(t, gs);
      const peak = total.peak.push(t, gs);
      const swing = peak - base;

      // 착지 유형용 채널별 켜짐 (자기 바닥값을 뺌)
      const on = chan.map((c, i) => {
        const cb = c.base.push(t, g[i]);
        const cp = c.peak.push(t, g[i]);
        const wasOn = c.onSince != null;
        let range, hi, lo;
        if (median10) {
          // 최근 걸음 봉우리 중앙값 기준. 걸음 기록이 모자라면(처음 몇 걸음) 최근 peakWindowMs 봉우리를 대신 씀
          const hist = peakHistory[i];
          range =
            (hist.length >= rules.strikeMinHistory ? median(hist) : cp) - cb;
          hi = cb + rules.strikeMedianOnRatio * range;
          lo = cb + 0.5 * rules.strikeMedianOnRatio * range;
        } else {
          // 최근 peakWindowMs 범위 기준
          range = cp - cb;
          hi = cb + Math.max(rules.channelMinUs, rules.onRatio * range);
          lo = cb + Math.max(rules.channelMinUs * 0.5, rules.offRatio * range);
        }
        if (median10 && range < rules.channelMinUs)
          c.onSince = null; // 거의 안 눌리는 채널(단선 포함)은 닿은 것으로 보지 않음
        else if (!wasOn && g[i] > hi) c.onSince = t;
        else if (wasOn && g[i] < lo) c.onSince = null;
        return c.onSince;
      });

      const onThreshold = base + rules.onRatio * swing;
      const offThreshold = base + rules.offRatio * swing;
      if (!cur) {
        const warm = t - firstAt >= rules.warmupMs;
        const moved = (gyroSinceLift ?? gyroRecentMax) >= rules.minSwingGyroDps;
        if (warm && moved && swing >= rules.minSwingUs && gs > onThreshold)
          start(t, on);
        if (!cur) continue;
      }
      // 걸음 안: 채널별 첫 닿음, 최대, 합계
      KEYS.forEach((k, i) => {
        if (on[i] != null && cur.first[k] === Infinity) cur.first[k] = on[i];
        cur.peak[k] = Math.max(cur.peak[k], g[i]);
        cur.sum[k] += g[i];
      });
      if (gs < offThreshold) {
        cur.liftAt = t;
        KEYS.forEach((k, i) => {
          peakHistory[i].push(cur.peak[k]);
          if (peakHistory[i].length > rules.strikeHistory)
            peakHistory[i].shift();
        });
        pending = cur;
        cur = null;
        gyroSinceLift = w; // 떨어진 순간부터 다시 모음
      }
    }
    carryLoss = 0;
    return drain();
  }

  const drain = () => done.splice(0);

  // 연결이 끊기거나 재연결로 흐름이 끊길 때: 진행 중인 걸음을 무효로 확정합니다.
  function interrupt() {
    gyroSinceLift = null; // 끊긴 뒤에는 다시 최근 구간으로 판단
    if (cur) {
      // 닿아 있는 채로 끊김: 떨어짐을 모르므로 디딘 시간이 비어 무효
      finish(cur, null);
      cur = null;
    }
    if (pending) {
      // 이미 떨어진 걸음: 디딘 시간은 알고 다음 닿음만 모름 (주기 비어 있음)
      finish(pending, null);
      pending = null;
    }
    return drain();
  }

  return { push, interrupt };
}
