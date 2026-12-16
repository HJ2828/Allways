import { participantRequest } from './session.js';
import { ApiError } from './transport.js';

const dateName = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'UTC',
  month: 'long',
  day: 'numeric',
});
const weekday = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'UTC',
  weekday: 'short',
});

function dayLabels(date) {
  const value = new Date(date + 'T00:00:00Z');
  const name = dateName.format(value);
  return { name, label: name + '(' + weekday.format(value) + ')' };
}

export async function getServerAnalysisDays(signal) {
  const { days } = await participantRequest('analysis/days', { signal });
  return days.map((day) => ({
    date: day.date,
    ...dayLabels(day.date),
    steps: day.steps,
    walkMinutes: day.walk_minutes,
  }));
}

function datePair(first, second) {
  if (
    first === second ||
    ![first, second].every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date ?? ''))
  ) {
    throw new ApiError(
      'invalid_dates',
      '비교할 날짜를 2가지 선택해주세요.',
      422,
    );
  }
  const [date_a, date_b] = [first, second].sort();
  return { date_a, date_b };
}

export async function getServerComparison(first, second, signal) {
  const response = await participantRequest('analysis/compare', {
    query: datePair(first, second),
    signal,
  });
  return mapServerComparison(response);
}

export function mapServerComparison(response) {
  const days = response.days.map((day, index) => {
    const series = index === 0 ? 'a' : 'b';
    const hourlyActivity = response.hourly.map((row) => ({
      fromHour: row.hour,
      steps: row[series].steps,
      walkMinutes: row[series].walk_minutes,
    }));
    return {
      date: day.date,
      ...dayLabels(day.date),
      steps: day.steps,
      walkMinutes: day.walk_minutes,
      comparable: day.comparable,
      heelPercent: day.heel_strike_pct,
      aiAnalysis: analysisStepCounts(response.ai_analysis?.[series], day.date),
      hourlyActivity,
      activity: hourlyActivity.map((slot) => slot.walkMinutes),
      rhythm: response.rhythm.map((row) => ({
        fromHour: row.hour,
        toHour: row.hour + 1,
        leftSec: row[series].stance_left_sec,
        rightSec: row[series].stance_right_sec,
        beatIntervalSec: row[series].beat_interval_sec,
      })),
    };
  });
  return {
    before: days[0],
    after: days[1],
    difference: null,
    comparable: days.every((day) => day.comparable),
    headlines: response.headlines,
    aiAnalysis: null, // 기존 합계 필드. 날짜별 값은 before/after.aiAnalysis에 있습니다.
  };
}

function analysisStepCounts(data, date) {
  if (!data || data.local_date !== date) return null;
  const left = analysisFoot(
    data.event_method_left,
    data.model_steps_left,
    data.rule_steps_left,
  );
  const right = analysisFoot(
    data.event_method_right,
    data.model_steps_right,
    data.rule_steps_right,
  );
  if (!left || !right) return null;
  return { left, right, warnings: data.warnings };
}

function analysisFoot(method, modelSteps, ruleSteps) {
  if (method !== 'model' && method !== 'rule') return null;
  const steps = method === 'model' ? modelSteps : ruleSteps;
  return Number.isInteger(steps) && steps >= 0 ? { method, steps } : null;
}

function summaryResponse(body) {
  return { textLines: body.text_lines, source: body.source };
}

export async function getComparisonSummary(first, second, signal) {
  return summaryResponse(
    await participantRequest('analysis/compare/summary', {
      query: datePair(first, second),
      signal,
      timeoutMs: 15000,
    }),
  );
}

export async function getDailySummary(date, kind, signal) {
  return summaryResponse(
    await participantRequest('analysis/daily', {
      query: { date, kind },
      signal,
      timeoutMs: 15000,
    }),
  );
}
