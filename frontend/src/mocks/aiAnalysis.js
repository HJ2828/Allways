// Figma S-04 · AI분석 (1423:14596)의 24개 시간대 컴포넌트 수치.
const activityBefore = [
  0, 0, 0, 0, 0, 0, 4, 3, 8, 6, 0, 0, 12, 8, 0, 0, 12, 0, 7, 5, 4, 2, 0, 0,
];
const activityAfter = [
  0, 0, 0, 4, 0, 8, 0, 0, 0, 7, 0, 19, 8, 0, 0, 12, 23, 5, 8, 0, 0, 0, 0, 0,
];
const stepsBefore = [
  0, 0, 0, 0, 0, 0, 319, 239, 637, 478, 0, 0, 956, 637, 0, 0, 125, 0, 558, 398,
  319, 159, 0, 0,
];
const stepsAfter = [
  0, 0, 0, 405, 0, 810, 0, 0, 0, 709, 0, 1924, 810, 0, 0, 1216, 346, 507, 810,
  0, 0, 0, 0, 0,
];
const hourly = (minutes, steps) =>
  minutes.map((walkMinutes, fromHour) => ({
    fromHour,
    walkMinutes,
    steps: steps[fromHour],
  }));
export const analysisDays = [
  {
    date: '2026-12-17',
    label: '12월 17일(목)',
    comparable: true,
    steps: 7537,
    walkMinutes: 94,
  },
  {
    date: '2026-12-16',
    label: '12월 16일(수)',
    comparable: true,
    steps: 5104,
    walkMinutes: 47,
  },
  {
    date: '2026-12-15',
    label: '12월 15일(화)',
    comparable: true,
    steps: 5104,
    walkMinutes: 47,
  },
  {
    date: '2026-12-03',
    label: '12월 3일(목)',
    comparable: true,
    steps: 4825,
    walkMinutes: 71,
  },
];

export const analysisRecords = {
  '2026-12-03': {
    steps: 4825,
    heelPercent: 74,
    aiAnalysis: {
      left: { method: 'model', steps: 2412 },
      right: { method: 'model', steps: 2413 },
      warnings: [],
    },
    activity: activityBefore,
    hourlyActivity: hourly(activityBefore, stepsBefore),
    selectedActivity: { fromHour: 16, walkMinutes: 12, steps: 125 },
    rhythm: [
      { fromHour: 6, leftSec: 0.43, rightSec: 0.46 },
      { fromHour: 7, leftSec: 0.49, rightSec: 0.52 },
      { fromHour: 8, leftSec: 0.55, rightSec: 0.58 },
      { fromHour: 9, leftSec: 0.61, rightSec: 0.64 },
      { fromHour: 10, leftSec: 0.61, rightSec: 0.63 },
      { fromHour: 11, leftSec: 0.73, rightSec: 0.76 },
      { fromHour: 12, leftSec: 0.79, rightSec: 0.46 },
      { fromHour: 13, leftSec: 0.43, rightSec: 0.52 },
      { fromHour: 14, leftSec: 0.49, rightSec: 0.58 },
      { fromHour: 15, leftSec: 0.55, rightSec: 0.64 },
      { fromHour: 16, leftSec: 0.61, rightSec: 0.7 },
      { fromHour: 17, leftSec: 0.67, rightSec: 0.76 },
      { fromHour: 18, leftSec: 0.73, rightSec: 0.46 },
      { fromHour: 19, leftSec: 0.79, rightSec: 0.52 },
      { fromHour: 20, leftSec: 0.43, rightSec: 0.58 },
      { fromHour: 21, leftSec: 0.49, rightSec: 0.64 },
    ],
  },
  '2026-12-17': {
    steps: 7537,
    heelPercent: 80,
    aiAnalysis: {
      left: { method: 'model', steps: 3748 },
      right: { method: 'rule', steps: 3789 },
      warnings: ['오른발 센서 신호가 일부 끊겼어요.'],
    },
    activity: activityAfter,
    hourlyActivity: hourly(activityAfter, stepsAfter),
    selectedActivity: { fromHour: 16, walkMinutes: 23, steps: 346 },
    rhythm: [
      { fromHour: 6, leftSec: 0.55, rightSec: 0.57 },
      { fromHour: 7, leftSec: 0.61, rightSec: 0.64 },
      { fromHour: 8, leftSec: 0.68, rightSec: 0.72 },
      { fromHour: 9, leftSec: 0.75, rightSec: 0.79 },
      { fromHour: 10, leftSec: 0.85, rightSec: 0.87 },
      { fromHour: 11, leftSec: 0.88, rightSec: 0.57 },
      { fromHour: 12, leftSec: 0.55, rightSec: 0.64 },
      { fromHour: 13, leftSec: 0.61, rightSec: 0.72 },
      { fromHour: 14, leftSec: 0.68, rightSec: 0.79 },
      { fromHour: 15, leftSec: 0.75, rightSec: 0.87 },
      { fromHour: 16, leftSec: 0.81, rightSec: 0.57 },
      { fromHour: 17, leftSec: 0.88, rightSec: 0.64 },
      { fromHour: 18, leftSec: 0.55, rightSec: 0.72 },
      { fromHour: 19, leftSec: 0.61, rightSec: 0.79 },
      { fromHour: 20, leftSec: 0.68, rightSec: 0.87 },
      { fromHour: 21, leftSec: 0.75, rightSec: 0.57 },
    ],
  },
};

export const analysisPair = {
  beforeDate: '2026-12-03',
  afterDate: '2026-12-17',
};
