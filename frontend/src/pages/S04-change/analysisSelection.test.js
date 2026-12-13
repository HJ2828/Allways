import assert from 'node:assert/strict';
import test from 'node:test';
import {
  toggleAnalysisDate,
  isAnalysisDateDisabled,
} from './analysisSelection.js';

test('두 날짜를 선택하면 새 날짜를 막고 선택된 날짜는 해제할 수 있다', () => {
  let dates = toggleAnalysisDate([], '2026-12-03');
  assert.equal(isAnalysisDateDisabled(dates, '2026-12-16'), false);
  dates = toggleAnalysisDate(dates, '2026-12-17');
  assert.equal(isAnalysisDateDisabled(dates, '2026-12-16'), true);
  assert.equal(isAnalysisDateDisabled(dates, '2026-12-03'), false);
  assert.deepEqual(toggleAnalysisDate(dates, '2026-12-16'), dates);
  dates = toggleAnalysisDate(dates, '2026-12-03');
  assert.deepEqual(dates, ['2026-12-17']);
  assert.equal(isAnalysisDateDisabled(dates, '2026-12-16'), false);
  dates = toggleAnalysisDate(dates, '2026-12-16');
  assert.deepEqual(dates, ['2026-12-17', '2026-12-16']);
  assert.equal(new Set(dates).size, 2);
});
