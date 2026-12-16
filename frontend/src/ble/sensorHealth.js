import { SENSOR_RULES } from './config.js';
import { createStepDetector } from './steps.js';

// 단선 의심 (FR-AD-103): 다른 채널에서 걸음이 brokenAfterSteps 개 감지되는 동안
// 어떤 채널의 원시값(ADC)이 계속 brokenBelowAdc 미만이면 그 채널을 '단선 의심'으로 봅니다.
// 그 채널에서 brokenBelowAdc 이상 값이 한 번이라도 읽히면 바로 풀립니다. 기준값은 모두 [확인 필요].
// 채널 순서는 [H, M1, M5] (원시 패킷 순서). 걸음 판정과 따로 자기 판정기를 돌려서 로그인·시험 모드와 상관없이 동작합니다.
export function createSensorHealth(side, rules = SENSOR_RULES) {
  let detector = createStepDetector(side);
  const quietSteps = [0, 0, 0]; // 채널이 마지막으로 읽힌 뒤 감지된 걸음 수
  const broken = [false, false, false];

  return {
    // samples: 디코드된 샘플 (압력이 없는 클립 샘플은 건너뜀)
    push(samples) {
      const insole = samples.filter((s) => s.p);
      if (!insole.length) return;
      const active = [0, 1, 2].map((c) =>
        insole.some((s) => s.p[c] >= rules.brokenBelowAdc),
      );
      const n = detector.push(insole, 0).length;
      for (let c = 0; c < 3; c++) {
        if (active[c]) quietSteps[c] = 0;
        else quietSteps[c] += n;
        broken[c] = quietSteps[c] >= rules.brokenAfterSteps;
      }
    },
    // 새로 연결되면 처음부터 다시 봅니다.
    reset() {
      detector = createStepDetector(side);
      quietSteps.fill(0);
      broken.fill(false);
    },
    /** [H, M1, M5] 단선 의심 여부 */
    broken: () => [...broken],
  };
}
