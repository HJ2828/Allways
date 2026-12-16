import assert from 'node:assert/strict';
import test from 'node:test';
import { createFootStateAnalyzer } from './footState.js';

function sample({ heel = 0, inner = 0, outer = 0, gyro = 0 } = {}) {
  return {
    pressure: { heel, forefootInner: inner, forefootOuter: outer },
    accelerometer: { x: 0, y: 0, z: 1 },
    gyroscope: { x: gyro, y: 0, z: 0 },
  };
}

test('압력 위치에 따라 뒤꿈치·앞꿈치·전체·들림을 구분한다', () => {
  const analyzer = createFootStateAnalyzer();
  assert.equal(analyzer.push(sample({ heel: 2400, inner: 0, outer: 0 }), 0).contactLabel, '뒤꿈치가 닿고 있어요');
  assert.equal(analyzer.push(sample({ heel: 0, inner: 2400, outer: 2200 }), 100).contactLabel, '앞꿈치가 닿고 있어요');
  assert.equal(analyzer.push(sample({ heel: 2400, inner: 2400, outer: 2200 }), 200).contactLabel, '모두 닿고 있어요');
  assert.equal(analyzer.push(sample(), 300).contactLabel, '발을 들고 있어요');
});

test('자이로 변화가 있으면 걷는 중으로 표시한다', () => {
  const analyzer = createFootStateAnalyzer();
  analyzer.push(sample({ heel: 2400, inner: 2400, outer: 2200 }), 0);
  const result = analyzer.push(sample({ heel: 0, inner: 0, outer: 0, gyro: 50 }), 100);
  assert.equal(result.activity, 'lifted');
  const next = analyzer.push(sample({ heel: 2400, inner: 2400, outer: 2200, gyro: 50 }), 200);
  assert.equal(next.activity, 'walking');
});
