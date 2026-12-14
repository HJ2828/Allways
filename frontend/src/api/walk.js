import {
  analysisProgress,
  emptyWalkHome,
  todayWalk,
  weekWalks,
  walkHistory,
} from '../mocks/walk.js';
import { respond } from './respond.js';
import { liveApiEnabled } from './transport.js';
import { getParticipantContext, participantRequest } from './session.js';
import { getServerWalk, getServerWeek, todayInSeoul } from './walkServer.js';

const CLEARED_KEY = 'allways.demo.walk-records-cleared';

export function clearWalkRecords() {
  window.localStorage.setItem(CLEARED_KEY, 'true');
}

// 새 걸음 만들기를 완료하면 시연 걸음 기록을 다시 제공합니다.
export function restoreWalkRecords() {
  window.localStorage.removeItem(CLEARED_KEY);
}

export function areWalkRecordsCleared() {
  if (liveApiEnabled) return false;
  return window.localStorage.getItem(CLEARED_KEY) === 'true';
}

/**
 * 오늘의 걸음 기록
 * @returns {Promise<import('./types.js').WalkRecord | null>}
 */
export async function getTodayWalk({ date, signal } = {}) {
  const visitor = getParticipantContext()?.participantType === 'visitor';
  const record = liveApiEnabled
    ? await getServerWalk(date, signal)
    : await respond(areWalkRecordsCleared() ? null : todayWalk);
  if (!visitor || !record) return record;
  return {
    ...record,
    comparison: { message: '오늘의 걸음 기록이에요', baselineDate: null },
  };
}

/**
 * 오늘을 포함한 최근 7일의 걸음 기록 여부
 * @returns {Promise<import('./types.js').WeekDay[]>}
 */
export function getWeekWalks({ signal } = {}) {
  if (liveApiEnabled) return getServerWeek(signal);
  return respond(areWalkRecordsCleared() ? [] : weekWalks);
}

/**
 * 홈의 과거 날짜별 걸음 기록. 기록 삭제 시 과거 데이터도 반환하지 않습니다.
 * @returns {Promise<Array<Pick<import('./types.js').WalkRecord, 'date' | 'steps' | 'walkMinutes' | 'minutesByTwoHours' | 'hourlyActivity'>>>}
 */
export async function getWalkHistory({ week, signal } = {}) {
  if (liveApiEnabled) {
    const days = week ?? (await getServerWeek(signal));
    const records = await Promise.all(
      days
        .filter((day) => !day.isToday && day.walked)
        .map((day) => getServerWalk(day.date, signal)),
    );
    return records.filter(Boolean);
  }
  return respond(areWalkRecordsCleared() ? [] : walkHistory);
}

// 오늘 기록이 없는 홈의 표시 데이터. 전체 삭제 시 과거 7일도 비웁니다.
export async function getEmptyWalkHome({ week, signal } = {}) {
  if (liveApiEnabled) {
    const days = week ?? (await getServerWeek(signal));
    return {
      date: days.find((day) => day.isToday)?.date ?? todayInSeoul(),
      week: days,
      hourlyActivity: [],
    };
  }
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
 * @returns {Promise<import('./types.js').AnalysisProgress | null>}
 */
export async function getAnalysisProgress({ signal } = {}) {
  if (getParticipantContext()?.participantType === 'visitor') return null;
  if (liveApiEnabled) {
    const data = await participantRequest('analysis-progress', { signal });
    return {
      leftSteps: data.left_steps,
      rightSteps: data.right_steps,
      requiredSteps: data.required_steps,
    };
  }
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
