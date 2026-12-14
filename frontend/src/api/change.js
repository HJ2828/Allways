import { changeOverview, compareDays } from '../mocks/change.js';
import { respond } from './respond.js';
import { areWalkRecordsCleared } from './walk.js';
import { participantRequest } from './session.js';
import { liveApiEnabled } from './transport.js';
import { todayInSeoul, offsetDay } from './walkServer.js';
import { getServerComparison } from './analysisServer.js';

function mapChangeResponse(value) {
  if (Array.isArray(value)) return value.map(mapChangeResponse);
  if (value == null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()),
      mapChangeResponse(field),
    ]),
  );
}

async function requestChange(path, query, signal) {
  return mapChangeResponse(await participantRequest(path, { query, signal }));
}

// 비교할 수 있는 이전 날. 기기 화면에서 [내 기록 지우기]를 하면 하나도 없습니다.
function comparableDays() {
  if (areWalkRecordsCleared()) return [];
  return [...compareDays.days, ...compareDays.olderDays].filter(
    (day) => day.comparable,
  );
}

/**
 * S-04 변화 화면 데이터
 * 변화 탭 첫 화면(default)은 비교할 수 있는 이전 날이 없으면 바로 S-04b(비교할 날 없음)를 돌려줍니다.
 * 걸음 모으는 중(collecting)은 [날짜 바꾸기]로 고른 날(compareDate)로 비교하는 날 이름을 바꿉니다.
 * @param {string} state 화면 상태 (?state= 값)
 * @param {string} [compareDate] 고른 비교할 날 (YYYY-MM-DD)
 * @returns {Promise<import('./types.js').ChangeOverview | import('./types.js').ChangeDetail | import('./types.js').ChangeEmpty | null>} 아직 만들지 않은 상태면 null
 */
export function getChangeOverview(state, compareDate, signal) {
  if (liveApiEnabled)
    return requestChange('change', { compare_date: compareDate }, signal);
  if (state === 'default' && comparableDays().length === 0) {
    return respond(changeOverview['S-04b']);
  }
  const data = changeOverview[state] ?? null;
  const day =
    data?.kind === 'collecting' &&
    comparableDays().find((item) => item.date === compareDate);
  if (!day) return respond(data);
  // "어제 · 12월 3일(목)" → 어제 / 12월 3일(목), "12월 2일(수)" → 12월 2일 / 12월 2일(수)
  const [first, rest] = day.label.split(' · ');
  const [, month, date] = day.date.split('-').map(Number);
  return respond({
    ...data,
    compareDay: rest ? first : `${month}월 ${date}일`,
    compareDate: rest ?? first,
  });
}

// 받침이 있으면 '과', 없으면 '와'. 예: "11월 30일과", "어제와"
function withAnd(word) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return `${word}${code >= 0 && code < 11172 && code % 28 === 0 ? '와' : '과'}`;
}

function toDetailDayName(day, todayDate) {
  if (day.date === todayDate) {
    return { date: day.date, title: day.label, name: '오늘', short: '오늘' };
  }
  const [, month, date] = day.date.split('-').map(Number);
  return {
    date: day.date,
    title: day.label,
    name: `${month}월 ${date}일`,
    short: `${month}. ${date}`,
  };
}

/**
 * S-04c 세부 분석: 이전·이후 날짜를 고른 결과
 * @param {string} [beforeDate] 이전 날 (YYYY-MM-DD). 없으면 기본값(11월 30일)
 * @param {string} [afterDate] 이후 날 (YYYY-MM-DD). 없으면 오늘
 * @returns {Promise<import('./types.js').ChangeDetail>}
 */
export function getChangeDetail(beforeDate, afterDate, signal) {
  if (liveApiEnabled)
    return requestChange(
      'change/detail',
      { before: beforeDate, after: afterDate },
      signal,
    );
  const base = changeOverview['S-04c'];
  const { today } = compareDays;
  const all = [today, ...compareDays.days, ...compareDays.olderDays];
  const find = (date) => all.find((day) => day.date === date && day.comparable);
  const beforeDay = find(beforeDate);
  const afterDay = find(afterDate);

  const before = beforeDay
    ? toDetailDayName(beforeDay, today.date)
    : base.before;
  const after = afterDay ? toDetailDayName(afterDay, today.date) : base.after;
  const amountOf = (day, fallback) =>
    day ? { steps: day.steps, walkMinutes: day.walkMinutes } : fallback;

  return respond({
    ...base,
    before,
    after,
    headline: `${withAnd(before.name)} 두 발을 디딘 시간이 달라졌어요.`,
    amount: {
      before: amountOf(beforeDay, base.amount.before),
      after: amountOf(afterDay, base.amount.after),
    },
  });
}

/**
 * S-04d 비교할 날 선택 시트의 날짜 목록
 * @param {{ includeToday?: boolean }} [options] includeToday: 맨 위에 오늘도 넣기 (S-04c [이후] 칸)
 * @returns {Promise<import('./types.js').CompareDayList>}
 */
export async function getCompareDays({ includeToday = false, signal } = {}) {
  if (liveApiEnabled) {
    const today = todayInSeoul();
    const [days, comparison] = await Promise.all([
      requestChange('change/days', undefined, signal),
      includeToday
        ? getServerComparison(offsetDay(today, -1), today, signal)
        : null,
    ]);
    const current = comparison?.after;
    if (current?.steps > 0) {
      days.unshift({
        date: current.date,
        label: current.label,
        comparable: current.comparable,
        steps: current.steps,
        walkMinutes: current.walkMinutes,
      });
    }
    const selectedDate = days.find((day) => day.comparable)?.date ?? null;
    const monthLabel = days.length
      ? Number(days[0].date.slice(5, 7)) + '월'
      : '';
    return { monthLabel, selectedDate, days };
  }
  const { monthLabel, selectedDate, today } = compareDays;
  const days = areWalkRecordsCleared() ? [] : compareDays.days;
  return respond({
    monthLabel,
    selectedDate,
    days: includeToday ? [today, ...days] : days,
  });
}

/**
 * [이전 날 더 보기]: 지금 목록보다 이전 날
 * @param {string} beforeDate 지금 목록의 가장 이른 날 (YYYY-MM-DD)
 * @returns {Promise<import('./types.js').CompareDay[]>} 더 없으면 빈 배열
 */
export function getOlderCompareDays(beforeDate) {
  if (liveApiEnabled)
    return requestChange('change/days', { before: beforeDate });
  return respond(compareDays.olderDays.filter((day) => day.date < beforeDate));
}
