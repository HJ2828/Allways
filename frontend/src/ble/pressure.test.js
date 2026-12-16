import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getDeviceOverview,
  getDeviceStatus,
  getInsolePairing,
} from '../api/device.js';
import { getPressureDemo } from '../api/pressureDemo.js';
import { deviceOverview } from '../mocks/device.js';
import { pressureDemo } from '../mocks/pressureDemo.js';
import {
  liveOverview,
  livePressureDemo,
  liveInsolePairing,
  liveConnection,
} from './liveDevice.js';
import {
  lastStance,
  pressureLevel,
  resetGMaxForTest,
  setCalibrationGMax,
  getGMax,
  observeGMax,
} from './pressure.js';

const mkSample = (i, p) => ({
  side: 'left',
  tsMs: 1000 + i * 10,
  seq: i,
  fmt: 2,
  p,
  acc: [0, 0, 0],
  gyr: [p.some(Boolean) ? 0 : 100, 0, 0], // 발이 떠 있을 때만 회전
});
// 한 걸음: 0.3초 비어 있음 → 뒤꿈치 → 앞발 → 떨어짐 → 0.3초 비어 있음
function step() {
  const list = [];
  const add = (n, p) => {
    for (let k = 0; k < n; k++) list.push(mkSample(list.length, p));
  };
  add(180, [0, 0, 0]); // 연결 직후 1.5초는 기준선만 모음
  add(20, [3500, 100, 100]); // 뒤꿈치
  add(20, [200, 3000, 3300]); // 앞발
  add(30, [0, 0, 0]);
  return list;
}

test('단계: G/G_max 를 0.2 단위로 나눔', () => {
  assert.equal(pressureLevel(0, 100), 0);
  assert.equal(pressureLevel(1, 100), 1);
  assert.equal(pressureLevel(20, 100), 1);
  assert.equal(pressureLevel(21, 100), 2);
  assert.equal(pressureLevel(60, 100), 3);
  assert.equal(pressureLevel(100, 100), 5);
  assert.equal(pressureLevel(500, 100), 5); // G_max 보다 커도 5
  assert.equal(pressureLevel(10, 0), 0);
});

test('G_max: 보정값이 있으면 그것을, 없으면 지금까지의 최대값', () => {
  resetGMaxForTest();
  assert.equal(getGMax(), null);
  observeGMax(step());
  const running = getGMax();
  assert.ok(running.H > 0 && running.M1 > 0 && running.M5 > 0);
  setCalibrationGMax({ H: 1900, M1: 650, M5: 520 });
  assert.deepEqual(getGMax(), { H: 1900, M1: 650, M5: 520 });
  setCalibrationGMax(null);
  assert.deepEqual(getGMax(), running);
});

test('직전 한 걸음을 시연 데이터와 같은 모양으로 줄임', () => {
  resetGMaxForTest();
  const samples = step();
  observeGMax(samples);
  const demo = lastStance(samples, getGMax());
  assert.ok(demo);
  assert.equal(demo.frames.length, 8);
  assert.deepEqual(demo.frames.at(-1), [0, 0, 0]);
  assert.ok(
    demo.frames.every(
      (f) => f.length === 3 && f.every((v) => v >= 0 && v <= 5),
    ),
  );
  assert.ok(demo.frames[0][0] > demo.frames[0][1]); // 처음엔 뒤꿈치가 가장 셈
  assert.ok(demo.frames[6][2] > demo.frames[6][0]); // 끝엔 앞발 안쪽이 뒤꿈치보다 셈
  assert.ok(demo.stanceMs >= 300 && demo.stanceMs <= 500);
  assert.ok(demo.cycleMs > demo.stanceMs * 1.5);
  assert.deepEqual(Object.keys(demo).sort(), Object.keys(pressureDemo).sort());
});

test('걸음이 없거나 아직 발이 닿아 있으면 null', () => {
  const gmax = { H: 1, M1: 1, M5: 1 };
  assert.equal(lastStance([], gmax), null);
  assert.equal(lastStance(step().slice(0, 205), gmax), null); // 아직 닿아 있음
  assert.equal(lastStance(step(), null), null);
  assert.equal(livePressureDemo({ left: [], right: [] }, gmax), null);
});

const foot = (over = {}) => ({
  status: 'connected',
  deviceName: null,
  info: { batteryPercent: 82, sampleRateHz: 100 },
  lostSamples: 0,
  packets: 5,
  lastPacketAt: 5000,
  error: null,
  ...over,
});

test('실제 연결 상태 → 기기 화면 데이터', () => {
  const both = {
    left: foot(),
    right: foot({ info: { batteryPercent: 9, sampleRateHz: 100 } }),
  };
  const view = liveOverview(both, { left: step(), right: [] }, 5200);
  assert.equal(view.indicator, 'both');
  assert.equal(view.left.batteryPercent, 82);
  assert.equal(view.left.status, 'recording');
  assert.equal(view.left.received, '수신 100Hz');
  assert.equal(view.right.batteryTone, 'critical');
  assert.equal(view.sensorSummary, '정상');
  assert.deepEqual(
    Object.keys(view).sort(),
    Object.keys(deviceOverview.default).sort(),
  );
  const stale = liveOverview(both, { left: [], right: [] }, 9000);
  assert.equal(stale.left.status, 'waiting');

  const oneFoot = { left: foot(), right: foot({ status: 'disconnected' }) };
  assert.equal(liveConnection(oneFoot), 'right-off');
  assert.equal(
    liveOverview(oneFoot, { left: [], right: [] }).title,
    '연결 상태를 확인해주세요.',
  );
  assert.equal(
    liveOverview(
      { left: foot({ status: 'idle' }), right: foot({ status: 'idle' }) },
      { left: [], right: [] },
    ),
    null,
  );
  assert.deepEqual(
    liveInsolePairing(oneFoot).insoles.map((i) => i.status),
    ['connected', 'searching'],
  );
  const saturated = [mkSample(0, [4095, 100, 100])];
  assert.equal(
    liveOverview(both, { left: saturated, right: [] }).sensorSummary,
    '확인 필요',
  );
});

test('인솔이 연결되지 않으면 api 는 가짜 데이터를 그대로 돌려줌 (기본)', async () => {
  assert.deepEqual(await getDeviceOverview('default'), deviceOverview.default);
  assert.deepEqual(await getPressureDemo(), pressureDemo);
  assert.equal((await getDeviceStatus()).connection, 'both');
  assert.equal((await getInsolePairing()).insoles[1].status, 'searching');
});
