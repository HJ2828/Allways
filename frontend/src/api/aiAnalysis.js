import {
  analysisDays,
  analysisRecords,
  analysisPair,
} from '../mocks/aiAnalysis.js';
import { respond } from './respond.js';
import {
  getServerAnalysisDays,
  getServerComparison,
} from './analysisServer.js';
import { liveApiEnabled } from './transport.js';
import { areWalkRecordsCleared } from './walk.js';

/** @returns {Promise<import('./types.js').CompareDay[]>} */
export function getAnalysisDays(signal) {
  if (liveApiEnabled) return getServerAnalysisDays(signal);
  return respond(
    areWalkRecordsCleared()
      ? []
      : analysisDays.map((day) => ({
          ...day,
          ...activityTotals(analysisRecords[day.date]),
        })),
  );
}

function activityTotals(record) {
  if (!record?.hourlyActivity) return {};
  return record.hourlyActivity.reduce(
    (sum, slot) => ({
      steps: sum.steps + slot.steps,
      walkMinutes: sum.walkMinutes + slot.walkMinutes,
    }),
    { steps: 0, walkMinutes: 0 },
  );
}

/**
 * 두 날짜를 검증하고 이전 날짜부터 정렬합니다. 없는 지표는 null로 반환합니다.
 * @returns {Promise<import('./types.js').AIAnalysisComparison | null>}
 */
export function getAIAnalysisComparison(beforeDate, afterDate, signal) {
  if (liveApiEnabled) return getServerComparison(beforeDate, afterDate, signal);
  beforeDate ??= analysisPair.beforeDate;
  afterDate ??= analysisPair.afterDate;
  if (areWalkRecordsCleared()) return respond(null);
  if (
    beforeDate === afterDate ||
    ![beforeDate, afterDate].every((date) =>
      analysisDays.some((day) => day.date === date),
    )
  ) {
    return Promise.reject(new Error('비교할 날짜를 2가지 선택해주세요.'));
  }
  const dates = [beforeDate, afterDate].sort();
  const makeDay = (date) => {
    const day = analysisDays.find((item) => item.date === date);
    return {
      ...day,
      name: day.label.split('(')[0],
      heelPercent: null,
      aiAnalysis: null,
      activity: null,
      hourlyActivity: null,
      selectedActivity: null,
      rhythm: null,
      ...analysisRecords[date],
      ...activityTotals(analysisRecords[date]),
    };
  };
  const before = makeDay(dates[0]);
  const after = makeDay(dates[1]);
  return respond({
    before,
    after,
    difference:
      dates[0] === analysisPair.beforeDate &&
      dates[1] === analysisPair.afterDate
        ? {
            walkMinutes: after.walkMinutes - before.walkMinutes,
            steps: after.steps - before.steps,
          }
        : null,
  });
}
