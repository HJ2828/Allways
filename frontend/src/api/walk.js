import { analysisProgress, todayWalk, weekWalks } from '../mocks/walk.js';
import { respond } from './respond.js';
import { isServerMode, participantPath, request } from './server.js';
import { clearSyncQueue } from './syncQueue.js';

const CLEARED_KEY = 'allways.demo.walk-records-cleared';

// 서버 모드: 마지막으로 받은 오늘 기록이 비어 있었는지.
// S-03은 기록이 없을 때 areWalkRecordsCleared()로 "기록이 없습니다"를 보여 주므로 같은 신호를 씁니다.
let serverTodayEmpty = false;

/**
 * 내 기록 지우기 (S-01). 서버 모드에서는 서버의 내 기록을 모두 지웁니다 (REQ-07.2).
 * 실패하면 오류를 던집니다.
 * @returns {Promise<void>}
 */
export async function clearWalkRecords() {
  if (isServerMode()) {
    // 못 보낸 묶음을 먼저 지웁니다. 남겨 두면 지운 기록이 다음 업로드 때 다시 올라갑니다.
    await clearSyncQueue();
    await request(participantPath('/records'), { method: 'DELETE' });
    serverTodayEmpty = true;
    return;
  }
  window.localStorage.setItem(CLEARED_KEY, 'true');
}

// 새 걸음 만들기를 완료하면 시연 걸음 기록을 다시 제공합니다.
export function restoreWalkRecords() {
  window.localStorage.removeItem(CLEARED_KEY);
}

export function areWalkRecordsCleared() {
  if (isServerMode()) return serverTodayEmpty;
  return window.localStorage.getItem(CLEARED_KEY) === 'true';
}

// daily_walks 한 행(snake_case) → WalkRecord(camelCase). 대응표 2절.
function toWalkRecord(row) {
  return {
    date: row.walk_date,
    // 평소 비교 문장은 서버가 만듭니다 (REQ-05.3 문장 규칙, REQ-07.1 금지 표현 검사).
    // baselineDate는 3일 평소의 첫날입니다.
    comparison: {
      message: row.comparison.message,
      baselineDate: row.comparison.baseline_date,
    },
    observation: {
      title: row.observation.title,
      note: row.observation.note,
    },
    // landingAngle: 서버에서 만들지 않기로 함 (DB 설계 v3 6절). S-03a 담당과 정리 필요. 그때까지 가짜 데이터
    landingAngle: structuredClone(todayWalk.landingAngle),
    walkMinutes: row.walk_minutes,
    steps: row.steps,
    stepsPerMinute: row.steps_per_minute,
    minutesByTwoHours: row.minutes_by_two_hours,
    contactTime: {
      leftSec: row.contact_left_sec,
      rightSec: row.contact_right_sec,
      averageSec: row.contact_average_sec,
      asymmetryPercent: row.contact_asymmetry_percent,
    },
    heelStrikePercent: row.heel_strike_percent,
    stepIntervalVariationPercent: row.step_interval_variation_percent,
    pressure: {
      left: {
        forefootInner: row.pressure_left_forefoot_inner,
        forefootOuter: row.pressure_left_forefoot_outer,
        heel: row.pressure_left_heel,
      },
      right: {
        forefootInner: row.pressure_right_forefoot_inner,
        forefootOuter: row.pressure_right_forefoot_outer,
        heel: row.pressure_right_heel,
      },
    },
    lastRecordedAt: row.last_recorded_at,
  };
}

/**
 * 오늘의 걸음 기록. 기록이 없으면 null
 * @returns {Promise<import('./types.js').WalkRecord | null>}
 */
export async function getTodayWalk() {
  if (isServerMode()) {
    const row = await request(participantPath('/walks/today'));
    serverTodayEmpty = row === null;
    return row && toWalkRecord(row);
  }
  return respond(areWalkRecordsCleared() ? null : todayWalk);
}

/**
 * 이번 주(월~일) 요일별 걸은 날
 * @returns {Promise<import('./types.js').WeekDay[]>}
 */
export async function getWeekWalks() {
  if (isServerMode()) {
    const days = await request(participantPath('/walks/week'));
    return days.map((day) => ({ date: day.date, walked: day.walked, isToday: day.is_today }));
  }
  return respond(areWalkRecordsCleared() ? [] : weekWalks);
}

/**
 * 보행 지표 분석 준비 진행도 (양발 유효 걸음 수)
 * @returns {Promise<import('./types.js').AnalysisProgress>}
 */
export async function getAnalysisProgress() {
  if (isServerMode()) {
    const body = await request(participantPath('/analysis-progress'));
    return {
      leftSteps: body.left_steps,
      rightSteps: body.right_steps,
      requiredSteps: body.required_steps,
    };
  }
  return respond(areWalkRecordsCleared()
    ? { leftSteps: 0, rightSteps: 0, requiredSteps: analysisProgress.requiredSteps }
    : analysisProgress);
}
