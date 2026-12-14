import {
  calibrationOverview,
  calibrationResult,
  calibrationSteps,
  calibrationSensitivities,
} from '../mocks/calibration.js';
import { respond } from './respond.js';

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
