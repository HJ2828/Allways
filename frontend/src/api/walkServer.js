import { participantRequest } from './session.js';

const seoulDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export function todayInSeoul() {
  return seoulDate.format(new Date());
}

export function offsetDay(date, offset) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + offset);
  return day.toISOString().slice(0, 10);
}

export async function getServerWeek(signal) {
  const rows = await participantRequest('walks/week', { signal });
  const end = rows.find((day) => day.is_today)?.date ?? todayInSeoul();
  const start = offsetDay(end, -6);
  const older =
    start < rows[0]?.date
      ? await participantRequest('walks/week', {
          query: { date: start },
          signal,
        })
      : [];
  return [...older, ...rows]
    .filter(({ date }) => date >= start && date <= end)
    .map((day) => ({
      date: day.date,
      walked: day.walked,
      isToday: day.date === end,
    }));
}

export async function getServerWalk(date, signal) {
  const record = await participantRequest('walks/today', {
    query: { date },
    signal,
  });
  if (!record) return null;
  const { hours } = await participantRequest('walks/hourly', {
    query: { date: record.walk_date },
    signal,
  });
  return {
    date: record.walk_date,
    walkMinutes: record.walk_minutes,
    steps: record.steps,
    stepsPerMinute: record.steps_per_minute,
    minutesByTwoHours: record.minutes_by_two_hours,
    hourlyActivity: hours.map((row) => ({
      fromHour: row.hour,
      steps: row.steps,
      walkMinutes:
        row.estimated_walk_ms == null ? null : row.estimated_walk_ms / 60000,
    })),
    contactTime: {
      leftSec: record.contact_left_sec,
      rightSec: record.contact_right_sec,
      averageSec: record.contact_average_sec,
      asymmetryPercent: record.contact_asymmetry_percent,
    },
    heelStrikePercent: record.heel_strike_percent,
    stepIntervalVariationPercent: record.step_interval_variation_percent,
    observation: record.observation,
    comparison: {
      message: record.comparison.message,
      baselineDate: record.comparison.baseline_date,
    },
    lastRecordedAt: record.last_recorded_at,
  };
}
