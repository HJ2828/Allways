import test from 'node:test';
import assert from 'node:assert/strict';
import { createSensorHealth } from './sensorHealth.js';
import { liveOverview } from './liveDevice.js';
import { makeWave } from './wave.js';

const walk = (n, t0 = 1700000000000) =>
  makeWave({
    t0,
    steps: Array.from({ length: n }, (_, i) => ({
      at: 2500 + i * 1200,
      stance: 700,
      first: 'heel',
    })),
  });
const feed = (health, samples) => {
  for (let i = 0; i < samples.length; i += 2)
    health.push(samples.slice(i, i + 2));
};
// 채널 하나를 계속 거의 0으로 만듭니다 (센서가 끊긴 것처럼)
const dead = (samples, channel, value = 5) =>
  samples.map((s) => ({
    ...s,
    p: s.p.map((v, c) => (c === channel ? value : v)),
  }));

test('다른 채널에서 걸음 10개가 감지되는 동안 한 채널이 계속 20 미만이면 단선 의심', () => {
  const health = createSensorHealth('left');
  feed(health, dead(walk(8), 1));
  assert.deepEqual(health.broken(), [false, false, false]); // 걸음이 아직 모자람
  feed(health, dead(walk(8, 1700000020000), 1));
  assert.deepEqual(health.broken(), [false, true, false]); // M1 만
});

test('정상 발은 단선 의심이 뜨지 않고, 값이 다시 읽히면 풀림, reset 하면 처음부터', () => {
  const health = createSensorHealth('right');
  feed(health, walk(14));
  assert.deepEqual(health.broken(), [false, false, false]);
  const broken = createSensorHealth('right');
  feed(broken, dead(walk(14), 2, 0));
  assert.deepEqual(broken.broken(), [false, false, true]);
  feed(broken, walk(3, 1700000030000)); // M5 가 다시 읽힘
  assert.deepEqual(broken.broken(), [false, false, false]);
  feed(broken, dead(walk(14, 1700000060000), 2, 0));
  broken.reset();
  assert.deepEqual(broken.broken(), [false, false, false]);
});

test('기기 상태 화면: 단선 의심이면 해당 센서가 broken, 요약은 확인 필요', () => {
  const foot = (status) => ({
    status,
    info: { batteryPercent: 80, sampleRateHz: 100 },
    deviceName: null,
    lastPacketAt: 1000,
  });
  const snap = { left: foot('connected'), right: foot('connected') };
  const view = liveOverview(snap, { left: [], right: [] }, 1500, {
    left: [false, true, false], // [H, M1, M5]
  });
  assert.deepEqual(view.sensorDetails.left, ['broken', 'normal', 'normal']); // [M1, M5, H]
  assert.equal(view.sensorSummary, '확인 필요');
});
