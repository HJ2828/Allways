// 인솔 연결·저장 설정값. 코드 곳곳에 숫자를 박지 않고 여기서만 바꿉니다.

// 분압 저항(Ω). 설명서 "회로와 저항값" 표.
// [확인 필요] M1·M5 저항은 걸음 테스트 뒤 확정됩니다. 지금은 H와 같은 2.2kΩ(설명서 R_OHM 예시)입니다.
// config/config.json의 sensor.r_divider [3300, 4700, 2200]는 펌웨어 초안 값이고 채널 순서가 적혀 있지 않아 쓰지 않습니다.
export const R_OHM = Object.freeze({ H: 2200, M1: 2200, M5: 2200 });

// 압력 5단계: p = G / G_max 를 0.2 단위로 나눕니다. [확인 필요] 걸음 테스트 뒤 확정.
export const PRESSURE_LEVELS = 5;

// 발이 닿은 것으로 보는 ADC 기준 / 포화 기준 (설명서 "착지·이지 판단 초깃값")
export const CONTACT_ADC = 300;
export const SATURATED_ADC = 4090;

// 연결이 끊긴 뒤 자동 재연결을 기다리는 시간 (config/config.json connection.reconnect_timeout_sec 와 같은 값)
export const RECONNECT_TIMEOUT_MS = 20000;

// 메모리에는 최근 10초만 둡니다 (NFR-DV-003).
export const LIVE_WINDOW_MS = 10000;

// 날짜별 원시 CSV 보관 기간(일). 이보다 오래된 날짜는 자동으로 지웁니다.
export const RETENTION_DAYS = 7;

// ── 걸음 판정 기준 (src/ble/steps.js) ─────────────────────────────────────────
// 움직이는 기준선 방식: 발마다 세 채널 전도도 합 Gs 에서 바닥값(base)과 봉우리(peak)를 실시간으로 구합니다.
//   닿음   Gs > base + onRatio  × (peak − base)
//   떨어짐 Gs < base + offRatio × (peak − base)   (켜짐·꺼짐 값을 달리해 떨림을 막음)
// [확인 필요] 아래 값은 모두 초깃값입니다. 실제 걸음 CSV로 한 번 맞췄고, 사람·신발이 바뀌면 다시 확인합니다.
export const STEP_RULES = Object.freeze({
  baseWindowMs: 2000, // 바닥값 = 최근 이 시간 동안 Gs 의 최솟값 (깔창 눌림 등으로 0이 아니어도 됨)
  peakWindowMs: 3000, // 봉우리 = 최근 이 시간 동안 Gs 의 최댓값 (서 있거나 앉으면 서서히 바닥값에 가까워짐)
  onRatio: 0.3,
  offRatio: 0.15,
  minSwingUs: 400, // peak − base 가 이보다 작으면(가만히 서 있음·앉음) 걸음으로 세지 않음 (Gs, µS)
  minSwingGyroDps: 30, // [확인 필요] 닿음 전 회전 크기 최댓값이 이보다 작으면 걸음으로 세지 않음 (실측: 제자리·앉았다 일어서기 95백분위 4~10dps, 걷기 60~200dps)
  gyroLookbackMs: 1500, // 직전 떨어짐이 아직 없을 때 회전을 보는 최근 구간
  warmupMs: 1500, // 연결 직후 이 시간 동안은 기준선을 모으기만 하고 걸음으로 세지 않음
  channelMinUs: 60, // 착지 유형: 채널의 (peak − base)가 이보다 작으면 그 채널은 닿지 않은 것으로 봄 (G, µS)
  strikeMethod: 'recent3s', // [확인 필요] 착지 유형 방식: 'recent3s'(최근 3초 범위의 onRatio, 기본) | 'median10'(최근 10걸음 봉우리 중앙값의 strikeMedianOnRatio)
  strikeEqualMs: 20, // 'recent3s': 뒤꿈치와 앞발이 이 시간 안에 닿으면 착지 유형을 unclear 로 봄
  strikeMedianOnRatio: 0.2, // 'median10': 채널이 바닥값 위로 (최근 걸음 봉우리 중앙값)의 이만큼을 넘으면 닿은 것으로 봄
  strikeMedianEqualMs: 30, // 'median10': 뒤꿈치와 앞발이 이 시간 안에 닿으면 unclear
  strikeHistory: 10, // 'median10': 기준으로 쓰는 최근 걸음 수
  strikeMinHistory: 3, // 'median10': 이보다 걸음 기록이 적으면(처음 몇 걸음) 최근 peakWindowMs 봉우리를 대신 씀
  maxLossRunSamples: 3, // [확인 필요] 한 걸음 안의 연속 샘플 결손이 이 개수(30ms) 이하면 유효 유지
  maxLossTotalSamples: 5, // [확인 필요] 한 걸음 전체 샘플 결손이 이 개수 이하면 유효 유지
  strikeLookbackMs: 150, // 발 닿음보다 이만큼 앞서 닿은 채널까지 첫 닿음으로 인정
  stanceMs: [200, 3000], // [확인 필요] 유효 걸음: 디딘 시간 (느린 걸음 중앙값이 1.7~1.9초라 상한 2초 → 3초)
  strideMs: [600, 4500], // [확인 필요] 유효 걸음: 같은 발 다음 닿음까지 (느린 걸음 주기 중앙값 3.2초라 상한 2.5초 → 4.5초)
});

// ── 센서 상태: 단선 의심 (FR-AD-103) ──────────────────────────────────────────
export const SENSOR_RULES = Object.freeze({
  brokenBelowAdc: 20, // [확인 필요] 이 값 미만(원시 ADC)이 계속되면 단선 의심 후보
  brokenAfterSteps: 10, // [확인 필요] 다른 채널에서 걸음이 이만큼 감지되는 동안 계속이면 단선 의심
});

// ── 서버 업로드 (src/ble/sync.js) ─────────────────────────────────────────────
export const SYNC_INTERVAL_MS = 20000; // 걸음을 모아 보내는 간격 (FR-AD-304)
