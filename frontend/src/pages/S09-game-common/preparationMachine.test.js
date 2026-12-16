import test from 'node:test';
import assert from 'node:assert/strict';
import { createMeasurement, measure, getBeat, measurementInputType } from './preparationMachine.js';

const press = (s, side, at) => measure(s, { type: 'press', side }, at);
const release = (s, side, at) => measure(s, { type: 'release', side }, at);
const tick = (s, at) => measure(s, { type: 'tick' }, at);

test('BLE 측정 2는 발을 들고 다시 디딜 때 1회로 센다', () => {
  let s = createMeasurement(2);
  s = measure(s, { type: measurementInputType(2, 'release', 'ble'), side: 'right' }, 100);
  assert.equal(s.count, 0);
  s = measure(s, { type: measurementInputType(2, 'press', 'ble'), side: 'right' }, 300);
  assert.equal(s.count, 1);
  assert.equal(measurementInputType(3, 'press', 'ble'), 'press');
  assert.equal(measurementInputType(2, 'release', 'keyboard'), 'release');
});

test('양발을 연속 3초 유지해야 통과한다', () => {
  let s = press(createMeasurement(1), 'left', 100);
  s = tick(s, 3100);
  assert.equal(s.status, 'active');
  s = press(s, 'right', 3200);
  assert.equal(tick(s, 6199).status, 'active');
  assert.equal(tick(s, 6200).status, 'success');
});
test('키를 일찍 떼면 유지 시간이 초기화된다', () => {
  let s = press(press(createMeasurement(1), 'left', 0), 'right', 0);
  s = release(s, 'left', 2000);
  assert.equal(s.holdElapsed, 0);
  s = press(s, 'left', 2500);
  assert.equal(tick(s, 5499).status, 'active');
  assert.equal(tick(s, 5500).status, 'success');
});
test('모든 단계는 장시간 입력이 없어도 기다린다', () => {
  for (const step of [1, 2, 3]) {
    const s = tick(createMeasurement(step), 3600000);
    assert.equal(s.status, 'active');
    assert.equal(s.count, 0);
    assert.equal(s.holdElapsed, 0);
  }
});
test('누른 채 반복하거나 누르지 않은 키를 떼어도 횟수가 늘지 않는다', () => {
  let s = press(createMeasurement(2), 'left', 100);
  s = press(s, 'left', 200);
  assert.equal(s.count, 0);
  s = release(s, 'right', 300);
  assert.equal(s.count, 0);
  assert.equal(release(s, 'left', 400).count, 1);
});
test('각 동작 사이를 오래 기다려도 세 번에 통과한다', () => {
  let s = createMeasurement(2);
  for (const at of [60000, 120000, 3600000])
    s = release(press(s, 'right', at - 50), 'right', at);
  assert.equal(s.status, 'success');
  assert.equal(s.count, 3);
});
test('동작을 오래 유지해도 떼면 한 회로 인식한다', () => {
  const s = press(createMeasurement(2), 'left', 100);
  assert.equal(release(s, 'left', 60000).count, 1);
});
test('동시에 두 발을 내리는 동작은 한 회로 센다', () => {
  let s = press(press(createMeasurement(2), 'left', 10), 'right', 20);
  s = release(release(s, 'left', 100), 'right', 100);
  assert.equal(s.count, 1);
});
test('박자 밖 입력, 한 박자에 여러 입력은 성공 횟수를 늘리지 않는다', () => {
  let s = release(press(createMeasurement(3), 'left', 100), 'left', 200);
  assert.equal(s.count, 0);
  s = release(press(s, 'right', 2010), 'right', 2020);
  s = release(press(s, 'right', 2030), 'right', 2040);
  assert.equal(s.count, 1);
});
test('다섯 번 이상 박자를 놓쳐도 완료 횟수를 유지하며 기다린다', () => {
  let s = release(press(createMeasurement(3), 'left', 2010), 'left', 2020);
  s = tick(s, 300000);
  assert.equal(s.status, 'active');
  assert.equal(s.count, 1);
});
test('박자 사이에 긴 공백이 있어도 세 번 맞추면 통과한다', () => {
  let s = tick(createMeasurement(3), 20000);
  for (const at of [22900, 46900, 70900])
    s = release(press(s, 'right', at - 50), 'right', at);
  assert.equal(s.status, 'success');
});

test('첫 원은 화면 진입 즉시 0부터 2초 동안 커진다', () => {
  assert.equal(getBeat(0).scale, 0);
  assert.equal(getBeat(0).growing, true);
  assert.equal(getBeat(1000).scale, 0.5);
  assert.equal(getBeat(2000).growing, false);
  assert.equal(getBeat(2000).scale, 1);
  assert.equal(getBeat(2200).scale, 1);
  assert.equal(getBeat(2201).scale, 0);
  assert.equal(getBeat(2999).growing, false);
  assert.equal(getBeat(3000).scale, 0);
  assert.equal(getBeat(4000).scale, 0.5);
});

test('두 번째와 세 번째 원도 같은 도달 시점에 한 번씩만 성공한다', () => {
  let s = createMeasurement(3);
  for (let cycle = 0; cycle < 3; cycle += 1) {
    const start = cycle * 3000;
    assert.equal(getBeat(start).scale, 0);
    assert.equal(getBeat(start + 1000).scale, 0.5);
    s = press(s, 'left', start + 2000);
    assert.equal(s.count, cycle + 1);
    s = release(s, 'left', start + 2100);
  }
  assert.equal(s.status, 'success');
});

test('점선 도달 전후 200ms인 1800~2200ms에서만 성공한다', () => {
  for (const [at, expected] of [
    [0, false],
    [1399, false],
    [1400, false],
    [1799, false],
    [1800, true],
    [1999, true],
    [1000, false],
    [2000, true],
    [2200, true],
    [2201, false],
    [4800, true],
    [5700, false],
  ]) {
    assert.equal(getBeat(at).canHit, expected);
    assert.equal(
      press(createMeasurement(3), 'left', at).count,
      expected ? 1 : 0,
    );
  }
});

test('소리 신호는 조기 허용 구간이 아닌 점선 도달 시점부터 발생한다', () => {
  assert.equal(getBeat(1800).canHit, true);
  assert.equal(getBeat(1800).cueDue, false);
  assert.equal(getBeat(1999).cueDue, false);
  assert.equal(getBeat(2000).cueDue, true);
  assert.equal(getBeat(2000).scale, 1);
  assert.equal(getBeat(2200).cueDue, true);
  assert.equal(getBeat(2201).cueDue, false);
  assert.equal(getBeat(5000).cueDue, true);
});

test('일찍 누른 키를 성공 구간에 떼거나 계속 누르고 있어도 성공하지 않는다', () => {
  const early = press(createMeasurement(3), 'left', 100);
  assert.equal(release(early, 'left', 1800).count, 0);
  assert.equal(tick(early, 1800).count, 0);
  assert.equal(press(early, 'left', 1800).count, 0);
});

test('성공 구간에는 키를 누르는 즉시 성공하고 양발 동시 입력도 한 번만 센다', () => {
  const s = press(createMeasurement(3), 'left', 1800);
  assert.equal(s.count, 1);
  assert.equal(press(s, 'right', 1810).count, 1);
});
test('포커스가 사라지면 유지/미완료 입력을 초기화한다', () => {
  let s = press(press(createMeasurement(1), 'left', 0), 'right', 0);
  s = measure(s, { type: 'reset' }, 1000);
  assert.deepEqual(s.held, []);
  assert.equal(s.holdSince, null);
  assert.equal(s.armed, null);
});
test('성공한 상태는 추가 입력으로 바뀌지 않는다', () => {
  let s = createMeasurement(2);
  for (const at of [100, 200, 300])
    s = release(press(s, 'left', at - 10), 'left', at);
  assert.equal(s.status, 'success');
  assert.equal(press(s, 'right', 400), s);
});
