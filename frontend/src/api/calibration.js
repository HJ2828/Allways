import {
  calibrationOverview,
  calibrationResult,
  calibrationSteps,
  calibrationSensitivities,
} from '../mocks/calibration.js';
import { testMode } from '../ble/testMode.js';
import { respond } from './respond.js';
import { participantRequest } from './session.js';
import { ApiError } from './transport.js';

const SENSITIVITY_KEY = 'allways.demo.calibration-sensitivity';
const SENSITIVITY_VALUES = { low: 25, normal: 50, high: 75 };

// 기준 25·50·75 중 가장 가까운 단계. 경고 구간과는 별개입니다.
export function getCalibrationSensitivityId(value) {
  if (value < 37.5) return 'low';
  return value < 62.5 ? 'normal' : 'high';
}

/** @returns {Promise<import('./types.js').SensitivityCalibration>} */
export function getSensitivityCalibration() {
  let saved = 'normal';
  let savedValue = 50;
  try {
    const stored = window.sessionStorage.getItem(SENSITIVITY_KEY);
    if (Object.hasOwn(SENSITIVITY_VALUES, stored)) {
      saved = stored;
      savedValue = SENSITIVITY_VALUES[stored];
    } else if (stored) {
      const parsed = JSON.parse(stored);
      if (
        parsed &&
        Number.isFinite(parsed.value) &&
        parsed.value >= 0 &&
        parsed.value <= 100
      ) {
        savedValue = parsed.value;
        saved = getCalibrationSensitivityId(savedValue);
      }
    }
  } catch {
    // 저장소를 읽을 수 없어도 기본 감도로 보정을 시작합니다.
  }
  return respond({ saved, savedValue, options: calibrationSensitivities });
}

/** @param {'low' | 'normal' | 'high'} sensitivity */
export async function saveCalibrationSensitivity(
  sensitivity,
  value = SENSITIVITY_VALUES[sensitivity],
) {
  if (!calibrationSensitivities.some((option) => option.id === sensitivity)) {
    throw new Error('지원하지 않는 감도입니다.');
  }
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value > 100 ||
    getCalibrationSensitivityId(value) !== sensitivity
  ) {
    throw new Error('감도 값이 올바르지 않습니다.');
  }
  window.sessionStorage.setItem(
    SENSITIVITY_KEY,
    JSON.stringify({ sensitivity, value }),
  );
  return respond({ sensitivity, value });
}

/**
 * 센서 보정 안내의 단계 요약 (S-02 첫 화면 "보정 단계" 카드)
 * @returns {Promise<import('./types.js').CalibrationOverviewRow[]>}
 */
export function getCalibrationOverview() {
  return respond(calibrationOverview);
}

/**
 * 센서 보정 결과 (S-02-ST01 보정 완료 카드)
 * @returns {Promise<import('./types.js').CalibrationResult>}
 */
export function getCalibrationResult() {
  return respond(calibrationResult);
}

/**
 * 센서 보정 동작 단계 (S-02-STEP01~06). 순서대로 돌려줍니다.
 * @returns {Promise<import('./types.js').CalibrationStep[]>}
 */
export function getCalibrationSteps() {
  return respond(calibrationSteps);
}

/**
 * @param {import('./types.js').StandingCalibrationDraft} draft
 * @param {{signal?: AbortSignal}} options
 * @returns {Promise<'saved' | 'test-mode'>}
 */
export async function saveStandingCalibration(draft, { signal } = {}) {
  if (testMode.isOn()) return 'test-mode';
  const { clientCalibrationId, calibratedAt, channels } = draft;
  const saved = await participantRequest('calibrations', {
    method: 'POST',
    signal,
    body: {
      client_calibration_id: clientCalibrationId,
      posture: 'standing',
      calibrated_at: calibratedAt,
      channels: channels.map((channel) => ({
        side: channel.side === 'left' ? 'L' : 'R',
        channel: channel.channel,
        r_ohm: channel.rOhm,
        // PostgreSQL REAL 정밀도와 맞춰 동일 UUID 재전송 시 서버 비교가 일치하도록 합니다.
        g_zero_us: Math.fround(channel.gZeroUs),
        g_stand_us: Math.fround(channel.gStandUs),
      })),
      checks: [],
    },
  });
  if (
    saved?.id !== clientCalibrationId ||
    typeof saved.duplicate !== 'boolean'
  ) {
    throw new ApiError('invalid_response', '저장 결과를 확인하지 못했어요.');
  }
  return 'saved';
}
