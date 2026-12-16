import assert from 'node:assert/strict';
import test from 'node:test';
import { mapServerComparison } from './analysisServer.js';

const before = '2026-12-03';
const after = '2026-12-17';

function summary(date, methods = {}) {
  return {
    local_date: date,
    event_method_left: 'model',
    event_method_right: 'model',
    model_steps_left: 120,
    model_steps_right: 160,
    rule_steps_left: 80,
    rule_steps_right: 0,
    warnings: ['오른발 센서 신호가 일부 끊겼어요.'],
    ...methods,
  };
}

function compare(aiAnalysis) {
  return mapServerComparison({
    ai_analysis: aiAnalysis,
    days: [before, after].map((date) => ({ date, comparable: true })),
    hourly: [],
    rhythm: [],
  });
}

test('비교 응답의 a와 b를 각각 해당 날짜의 AI 걸음에 연결한다', () => {
  const aOnly = compare({ a: summary(before), b: null });
  assert.deepEqual(aOnly.before.aiAnalysis, {
    left: { method: 'model', steps: 120 },
    right: { method: 'model', steps: 160 },
    warnings: ['오른발 센서 신호가 일부 끊겼어요.'],
  });
  assert.equal(aOnly.after.aiAnalysis, null);

  const bOnly = compare({ a: null, b: summary(after) });
  assert.equal(bOnly.before.aiAnalysis, null);
  assert.deepEqual(bOnly.after.aiAnalysis, aOnly.before.aiAnalysis);

  const wrongDate = compare({ a: summary(after), b: null });
  assert.equal(wrongDate.before.aiAnalysis, null);
});

test('AI 분석이 없는 응답은 두 날짜 모두 null로 유지한다', () => {
  for (const empty of [null, { a: null, b: null }, undefined]) {
    const result = compare(empty);
    assert.equal(result.before.aiAnalysis, null);
    assert.equal(result.after.aiAnalysis, null);
    assert.equal(result.comparable, true);
  }
});

test('규칙으로 계산한 발은 규칙 걸음만 사용하며 0걸음도 보존한다', () => {
  const result = compare({
    a: summary(before, { event_method_left: 'rule' }),
    b: summary(after, { event_method_right: 'rule', warnings: [] }),
  });
  assert.deepEqual(result.before.aiAnalysis.left, {
    method: 'rule',
    steps: 80,
  });
  assert.deepEqual(result.before.aiAnalysis.right, {
    method: 'model',
    steps: 160,
  });
  assert.deepEqual(result.after.aiAnalysis.left, {
    method: 'model',
    steps: 120,
  });
  assert.deepEqual(result.after.aiAnalysis.right, { method: 'rule', steps: 0 });
  assert.deepEqual(result.after.aiAnalysis.warnings, []);
});
