import assert from 'node:assert/strict';
import test from 'node:test';
import { getAIAnalysisComparison, getAnalysisDays } from './aiAnalysis.js';

test('기본 비교 값, 날짜 조합 검증, 없는 데이터와 기록 삭제를 처리한다', async () => {
  const oldWindow = globalThis.window;
  let cleared = false;
  globalThis.window = {
    localStorage: { getItem: () => (cleared ? 'true' : null) },
  };
  try {
    const days = await getAnalysisDays();
    const data = await getAIAnalysisComparison();
    assert.equal(days.length, 4);
    assert.equal(data.before.steps, 4825);
    assert.equal(data.after.steps, 7537);
    assert.deepEqual(data.before.aiAnalysis?.left, {
      method: 'model',
      steps: 2412,
    });
    assert.deepEqual(data.after.aiAnalysis?.right, {
      method: 'rule',
      steps: 3789,
    });
    assert.equal(data.after.aiAnalysis?.warnings.length, 1);
    assert.equal(
      data.after.rhythm.find((slot) => slot.fromHour === 10).leftSec,
      0.85,
    );
    assert.equal(days.find((day) => day.date === data.after.date).steps, 7537);
    assert.equal(data.before.walkMinutes, 71);
    assert.equal(data.after.walkMinutes, 94);
    assert.deepEqual(data.difference, { walkMinutes: 23, steps: 2712 });
    for (const record of [data.before, data.after]) {
      const listDay = days.find((day) => day.date === record.date);
      assert.equal(record.hourlyActivity.length, 24);
      assert.equal(
        record.hourlyActivity.reduce((sum, slot) => sum + slot.walkMinutes, 0),
        record.walkMinutes,
      );
      assert.equal(
        record.hourlyActivity.reduce((sum, slot) => sum + slot.steps, 0),
        record.steps,
      );
      assert.equal(listDay.walkMinutes, record.walkMinutes);
      assert.equal(listDay.steps, record.steps);
    }
    assert.deepEqual(data.before.hourlyActivity[16], {
      fromHour: 16,
      walkMinutes: 12,
      steps: 125,
    });
    assert.deepEqual(data.after.hourlyActivity[16], {
      fromHour: 16,
      walkMinutes: 23,
      steps: 346,
    });
    assert.deepEqual(
      await getAIAnalysisComparison(data.after.date, data.before.date),
      data,
    );
    for (let i = 0; i < days.length; i++) {
      for (let j = i + 1; j < days.length; j++) {
        const pair = await getAIAnalysisComparison(days[i].date, days[j].date);
        assert.ok(pair.before.date < pair.after.date);
        assert.notEqual(pair.before.date, pair.after.date);
      }
    }
    const other = await getAIAnalysisComparison('2026-12-15', '2026-12-16');
    assert.equal(other.difference, null);
    assert.equal(other.before.rhythm, null);
    assert.equal(other.after.heelPercent, null);
    assert.equal(other.before.aiAnalysis, null);
    assert.equal(other.after.aiAnalysis, null);
    await assert.rejects(getAIAnalysisComparison('2026-12-17', '2026-12-17'));
    await assert.rejects(getAIAnalysisComparison('bad-input', '2026-12-17'));
    data.before.steps = 0;
    assert.equal((await getAIAnalysisComparison()).before.steps, 4825);
    cleared = true;
    assert.deepEqual(await getAnalysisDays(), []);
    assert.equal(await getAIAnalysisComparison(), null);
  } finally {
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
});
