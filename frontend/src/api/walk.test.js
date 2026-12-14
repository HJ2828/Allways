import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getWalkHistory,
  getWeekWalks,
  getTodayWalk,
  getEmptyWalkHome,
} from './walk.js';

test('home history matches recorded dates, totals, cloning, and deletion', async () => {
  const previousWindow = globalThis.window;
  let cleared = false;
  globalThis.window = {
    localStorage: { getItem: () => (cleared ? 'true' : null) },
  };
  try {
    const week = await getWeekWalks();
    const history = await getWalkHistory();
    const today = await getTodayWalk();
    for (const record of [today, ...history]) {
      assert.equal(record.hourlyActivity.length, 24);
      assert.deepEqual(
        record.hourlyActivity.map((slot) => slot.fromHour),
        Array.from({ length: 24 }, (_, i) => i),
      );
      assert.equal(
        record.hourlyActivity.reduce((sum, slot) => sum + slot.walkMinutes, 0),
        record.walkMinutes,
      );
      assert.equal(
        record.hourlyActivity.reduce((sum, slot) => sum + slot.steps, 0),
        record.steps,
      );
      for (let i = 0; i < 12; i += 1) {
        assert.equal(
          record.hourlyActivity[i * 2].walkMinutes +
            record.hourlyActivity[i * 2 + 1].walkMinutes,
          record.minutesByTwoHours[i],
        );
      }
    }
    assert.deepEqual(today.hourlyActivity[6], {
      fromHour: 6,
      walkMinutes: 1,
      steps: 108,
    });
    assert.deepEqual(today.hourlyActivity[21], {
      fromHour: 21,
      walkMinutes: 5,
      steps: 537,
    });
    assert.equal(today.walkMinutes, 42);
    assert.equal(today.steps, 4532);
    assert.notDeepEqual(history[0].hourlyActivity, history[1].hourlyActivity);
    assert.equal(
      history.length,
      week.filter((day) => day.walked && !day.isToday).length,
    );
    for (const record of history) {
      assert.ok(
        week.some(
          (day) => day.walked && !day.isToday && day.date === record.date,
        ),
      );
      assert.equal(record.minutesByTwoHours.length, 12);
      assert.equal(
        record.walkMinutes,
        record.minutesByTwoHours.reduce((a, b) => a + b, 0),
      );
      assert.ok(record.steps > 0);
    }
    assert.notDeepEqual(
      history[0].minutesByTwoHours,
      history[1].minutesByTwoHours,
    );
    assert.notDeepEqual(history[0].minutesByTwoHours, today.minutesByTwoHours);
    const empty = await getEmptyWalkHome();
    assert.equal(empty.hourlyActivity.length, 24);
    assert.ok(
      empty.hourlyActivity.every(
        (slot) => slot.walkMinutes === 0 && slot.steps === 0,
      ),
    );
    assert.ok(
      history.every((record) =>
        empty.week.some((day) => day.walked && day.date === record.date),
      ),
    );
    history[0].minutesByTwoHours[0] = 999;
    assert.notEqual((await getWalkHistory())[0].minutesByTwoHours[0], 999);
    cleared = true;
    assert.deepEqual(await getWalkHistory(), []);
    assert.ok((await getEmptyWalkHome()).week.every((day) => !day.walked));
  } finally {
    globalThis.window = previousWindow;
  }
});
