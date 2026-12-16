// S-12에서만 쓰는, 현재 브라우저 세션의 서 있기 기준값입니다.
// 준비 화면에서 양발의 안정된 ADC 샘플을 모아 발마다 H/M1/M5의 중앙값을 구합니다.
const SIDES = ['left', 'right'];
const STANDING_MS = 1500;
const MIN_SAMPLES = 12;
const MAX_SAMPLE_AGE_MS = 1200;

let standingBaseline = null;

const median = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

export function clearMyWalkBaseline() {
  standingBaseline = null;
}

export function getMyWalkBaseline(side) {
  return standingBaseline?.[side] ?? null;
}

export function isFreshFoot(foot, now = Date.now()) {
  return foot.status === 'connected' && foot.lastPacketAt != null &&
    now - foot.lastPacketAt <= MAX_SAMPLE_AGE_MS;
}

export function createStandingCapture() {
  const samples = { left: [], right: [] };
  const lastAt = { left: null, right: null };

  return {
    push(side, incoming, at = Date.now()) {
      if (!SIDES.includes(side)) return;
      for (const sample of incoming) {
        if (!sample.p || sample.p.length < 3) continue;
        samples[side].push({ at, p: sample.p.slice(0, 3) });
        lastAt[side] = at;
      }
      samples[side] = samples[side].filter((sample) => at - sample.at <= STANDING_MS);
    },
    reset(side) {
      if (!SIDES.includes(side)) return;
      samples[side] = [];
      lastAt[side] = null;
      clearMyWalkBaseline();
    },
    baseline(now = Date.now()) {
      const result = {};
      for (const side of SIDES) {
        const list = samples[side];
        if (list.length < MIN_SAMPLES || lastAt[side] == null ||
            now - lastAt[side] > MAX_SAMPLE_AGE_MS ||
            now - list[0].at < STANDING_MS - 150) return null;
        const values = [0, 1, 2].map((index) => median(list.map((sample) => sample.p[index])));
        const total = values.reduce((sum, value) => sum + value, 0);
        if (total < 1500 || values.filter((value) => value >= 250).length < 2) return null;
        const totals = list.map((sample) => sample.p.reduce((sum, value) => sum + value, 0));
        const deviations = totals.map((value) => Math.abs(value - total));
        if (median(deviations) > Math.max(300, total * 0.18)) return null;
        result[side] = values;
      }
      return result;
    },
  };
}

export function saveMyWalkBaseline(baseline) {
  if (!baseline?.left || !baseline?.right) return false;
  standingBaseline = { left: [...baseline.left], right: [...baseline.right] };
  return true;
}

export function isWholeFootLifted(pressure, baseline) {
  if (!pressure || !baseline) return false;
  const reference = baseline.reduce((sum, value) => sum + value, 0);
  const current = pressure.reduce((sum, value) => sum + value, 0);
  const reduced = pressure.filter((value, index) =>
    baseline[index] >= 250 && value <= baseline[index] * 0.55).length;
  return reference >= 1500 && reduced >= 2 &&
    current <= reference * 0.5 && reference - current >= 1000;
}

// 두 발 서기의 세 자세는 발마다 서 있기 기준과 압력 분포를 함께 비교합니다.
export function matchesStandingPose(pose, pressure, baseline) {
  if (!pressure || !baseline) return false;
  const [heel, inner, outer] = pressure;
  const [baseHeel, baseInner, baseOuter] = baseline;
  const front = inner + outer;
  const baseFront = baseInner + baseOuter;
  const total = heel + front;
  if (total < 1000) return false;
  if (pose === 'tiptoe')
    return front >= baseFront * 0.85 &&
      heel <= Math.max(300, baseHeel * 0.7) && front / total >= 0.6;
  if (pose === 'heel')
    return heel >= baseHeel * 0.85 &&
      front <= Math.max(300, baseFront * 0.7) && heel / total >= 0.5;
  if (pose === 'outer') {
    const baseShare = baseOuter / Math.max(baseFront, 1);
    return outer >= Math.max(250, baseOuter * 0.85) &&
      inner <= Math.max(300, baseInner * 0.8) &&
      outer / Math.max(front, 1) >= baseShare + 0.12;
  }
  return false;
}
