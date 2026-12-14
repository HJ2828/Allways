// S-03 오늘의 걸음 가짜 데이터 (Figma 하이파이 UI "S-03 · 오늘의 걸음"의 숫자·문장 그대로)
// 화면에서 직접 import하지 않습니다. api/walk.js를 통해 읽습니다. (AGENTS.md F9)
// 날짜는 시연용으로 DEMO_TODAY에 고정합니다. 요일 줄·날짜·비교 기준일이 모두 이 날짜 기준입니다.

/** @typedef {import('../api/types.js').WalkRecord} WalkRecord */
/** @typedef {import('../api/types.js').WeekDay} WeekDay */

// 시연에서 "오늘"로 보여줄 날 (목요일)
export const DEMO_TODAY = '2026-12-17';

// Figma 1470:3779, 1470:3930. 합계 42분 / 4,532걸음.
const todayMinutes = [
  0, 0, 0, 0, 0, 0, 1, 3, 3, 5, 0, 0, 7, 5, 0, 0, 0, 0, 4, 6, 3, 5, 0, 0,
];
const todaySteps = [
  0, 0, 0, 0, 0, 0, 108, 324, 324, 540, 0, 0, 755, 540, 0, 0, 0, 0, 432, 648,
  324, 537, 0, 0,
];
const hourly = (minutes, steps) =>
  minutes.map((walkMinutes, fromHour) => ({
    fromHour,
    walkMinutes,
    steps: steps[fromHour],
  }));

// 'YYYY-MM-DD'에 days일을 더한 날짜 (그 지역의 날짜)
function addDays(dateString, days) {
  const [y, m, d] = dateString.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

// Figma에서 비교 기준일은 기록한 날의 5일 전입니다 (12월 3일 ↔ 11월 28일).
const BASELINE_DAYS_BEFORE = 5;

/** @type {WalkRecord} */
export const todayWalk = {
  date: DEMO_TODAY,
  comparison: {
    message: '오늘은 평소보다 많이 걸었어요',
    baselineDate: addDays(DEMO_TODAY, -BASELINE_DAYS_BEFORE),
  },
  walkMinutes: 42,
  steps: 4532,
  stepsPerMinute: 108,
  // 00–02, 02–04, … 22–24시. 합계 42분 (Figma "Activity Timeline · 시연 예시")
  minutesByTwoHours: [0, 0, 0, 4, 8, 0, 12, 0, 0, 10, 8, 0],
  hourlyActivity: hourly(todayMinutes, todaySteps),
  contactTime: {
    leftSec: 0.61,
    rightSec: 0.63,
    averageSec: 0.62,
    asymmetryPercent: 3,
  },
  heelStrikePercent: 74,
  stepIntervalVariationPercent: 6,
  pressure: {
    left: { forefootInner: 3, forefootOuter: 2, heel: 5 },
    right: { forefootInner: 4, forefootOuter: 1, heel: 5 },
  },
  observation: {
    title: '오른발을 조금 더 오래 디뎠어요.',
    note: '평소와 다른지는 기록을 더 모아야 알 수 있어요.',
  },
  // 실험 지표 (Figma S-03a "두 발의 착지 각도": 12.0° / 14.4°, 차이 2.4°)
  landingAngle: { leftDeg: 12.0, rightDeg: 14.4 },
  // 시연의 마지막 기록 시각을 앱을 연 시각의 20초 전으로 둡니다.
  lastRecordedAt: new Date(Date.now() - 20 * 1000).toISOString(),
};

// 분석 준비 진행도 (Figma S-03-CS01: 왼발 12/20, 오른발 10/20 → 55%)
/** @type {import('../api/types.js').AnalysisProgress} */
export const analysisProgress = {
  leftSteps: 12,
  rightSteps: 10,
  requiredSteps: 20,
};

// 오늘까지 최근 7일. Figma 시연에서는 금요일, 토요일, 오늘에 기록이 있습니다.
/** @type {WeekDay[]} */
export const weekWalks = [true, true, false, false, false, false, true].map(
  (walked, i) => ({
    date: addDays(DEMO_TODAY, i - 6),
    walked,
    isToday: i === 6,
  }),
);

// Figma S-03a 홈 - 기록 없음. 과거 기록은 남고 오늘 활동만 비어 있습니다.
// 날짜 선택 동작 확인용 시연 기록. 과거 수치는 Figma 확정 값이 아닙니다.
export const walkHistory = [
  {
    date: addDays(DEMO_TODAY, -6),
    minutesByTwoHours: [0, 0, 0, 8, 4, 0, 0, 0, 10, 0, 8, 0],
  },
  {
    date: addDays(DEMO_TODAY, -5),
    minutesByTwoHours: [0, 0, 0, 0, 0, 12, 8, 0, 0, 4, 0, 0],
  },
].map((record) => {
  const walkMinutes = record.minutesByTwoHours.reduce(
    (sum, value) => sum + value,
    0,
  );
  // 과거 기록은 시연용 분포이며 2시간·하루 합계를 그대로 유지합니다.
  const minutes = record.minutesByTwoHours.flatMap((value) => [
    Math.floor(value / 3),
    value - Math.floor(value / 3),
  ]);
  return {
    ...record,
    walkMinutes,
    steps: walkMinutes * todayWalk.stepsPerMinute,
    hourlyActivity: hourly(
      minutes,
      minutes.map((value) => value * todayWalk.stepsPerMinute),
    ),
  };
});

export const emptyWalkHome = {
  date: DEMO_TODAY,
  minutesByTwoHours: Array(12).fill(0),
  hourlyActivity: hourly(Array(24).fill(0), Array(24).fill(0)),
  week: weekWalks.map((day) => ({
    ...day,
    walked: day.isToday ? false : day.walked,
  })),
};
