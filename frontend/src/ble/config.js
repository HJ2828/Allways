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
// [확인 필요] 아래 값은 모두 초깃값입니다. 걸음 테스트 데이터로 다시 맞춥니다. (설명서 "착지·이지 판단 초깃값")
export const STEP_RULES = Object.freeze({
  liftRatio: 0.5, // 세 채널 전도도 합이 그 걸음 봉우리의 이 비율 아래로 내려가면 발이 떨어진 것
  strikeEqualMs: 20, // 뒤꿈치와 앞발이 이 시간 안에 닿으면 착지 유형을 unclear 로 봄
  stanceMs: [200, 2000], // 유효 걸음: 닿은 시간
  strideMs: [600, 2500], // 유효 걸음: 같은 발 다음 닿음까지
});

// ── 서버 업로드 (src/ble/sync.js) ─────────────────────────────────────────────
export const SYNC_INTERVAL_MS = 20000; // 걸음을 모아 보내는 간격 (FR-AD-304)
