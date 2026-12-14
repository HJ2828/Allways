import {
  analysisProgress,
  emptyWalkHome,
  todayWalk,
  weekWalks,
  walkHistory,
} from '../mocks/walk.js';
import { respond } from './respond.js';

const CLEARED_KEY = 'allways.demo.walk-records-cleared';

export function clearWalkRecords() {
  window.localStorage.setItem(CLEARED_KEY, 'true');
}

// 새 걸음 만들기를 완료하면 시연 걸음 기록을 다시 제공합니다.
export function restoreWalkRecords() {
  window.localStorage.removeItem(CLEARED_KEY);
}

export function areWalkRecordsCleared() {
  return window.localStorage.getItem(CLEARED_KEY) === 'true';
}

/**
 * 오늘의 걸음 기록
 * @returns {Promise<import('./types.js').WalkRecord | null>}
 */
export function getTodayWalk() {
  return respond(areWalkRecordsCleared() ? null : todayWalk);
}

/**
 * 오늘을 포함한 최근 7일의 걸음 기록 여부
 * @returns {Promise<import('./types.js').WeekDay[]>}
 */
export function getWeekWalks() {
  return respond(areWalkRecordsCleared() ? [] : weekWalks);
}

/**
 * 홈의 과거 날짜별 걸음 기록. 기록 삭제 시 과거 데이터도 반환하지 않습니다.
 * @returns {Promise<Array<Pick<import('./types.js').WalkRecord, 'date' | 'steps' | 'walkMinutes' | 'minutesByTwoHours' | 'hourlyActivity'>>>}
 */
export function getWalkHistory() {
  return respond(areWalkRecordsCleared() ? [] : walkHistory);
}

// 오늘 기록이 없는 홈의 표시 데이터. 전체 삭제 시 과거 7일도 비웁니다.
export function getEmptyWalkHome() {
  return respond({
    ...emptyWalkHome,
    week: emptyWalkHome.week.map((day) => ({
      ...day,
      walked: areWalkRecordsCleared() ? false : day.walked,
    })),
  });
}

/**
 * 보행 지표 분석 준비 진행도 (양발 유효 걸음 수)
 * @returns {Promise<import('./types.js').AnalysisProgress>}
 */
export function getAnalysisProgress() {
  return respond(
    areWalkRecordsCleared()
      ? {
          leftSteps: 0,
          rightSteps: 0,
          requiredSteps: analysisProgress.requiredSteps,
        }
      : analysisProgress,
  );
}
