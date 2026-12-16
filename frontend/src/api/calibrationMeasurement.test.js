import assert from 'node:assert/strict';
import { test } from 'node:test';
import { R_OHM } from '../ble/config.js';
import { toG } from '../ble/decoder.js';
import {
  measureCalibrationStep,
  standingCalibrationChannels,
} from './calibrationMeasurement.js';

function fakeConnection() {
  const snapshot = {
    left: { status: 'connected' },
    right: { status: 'connected' },
  };
  const connections = new Set();
  const batches = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(callback) {
      connections.add(callback);
      return () => connections.delete(callback);
    },
    onSamples(callback) {
      batches.add(callback);
      return () => batches.delete(callback);
    },
    emit(side, adc, gyr = [0, 0, 0]) {
      for (const callback of batches) {
        callback(side, [{ p: [adc, adc, adc], gyr }]);
      }
    },
    disconnect(side) {
      snapshot[side].status = 'disconnected';
      for (const callback of connections) callback();
    },
    listeners: () => connections.size + batches.size,
  };
}

test('발 들기와 두 발 서기 구간에서 측정 발과 채널별 중앙값을 사용한다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const measure = async (step, left, right) => {
    const connection = fakeConnection();
    const result = measureCalibrationStep(step, 3000, {
      connection,
      now: Date.now,
    });
    for (let i = 0; i < left.length; i++) {
      t.mock.timers.tick(500);
      connection.emit('left', left[i]);
      connection.emit('right', right[i]);
    }
    t.mock.timers.tick(500);
    assert.equal(connection.listeners(), 0);
    return (await result).readings;
  };

  const zero = {
    ...(await measure(
      'lift-left',
      [100, 99, 101, 90, 800],
      Array(5).fill(700),
    )),
    ...(await measure(
      'lift-right',
      Array(5).fill(800),
      [90, 120, 110, 99, 500],
    )),
  };
  const stand = await measure(
    'stand',
    [800, 810, 900, 850, 1500],
    [850, 910, 900, 100, 1200],
  );
  const channels = standingCalibrationChannels(zero, stand);
  assert.equal(channels.length, 6);
  for (const [index, channel] of Object.keys(R_OHM).entries()) {
    const rOhm = R_OHM[channel];
    assert.deepEqual(channels[index], {
      side: 'left',
      channel,
      rOhm,
      gZeroUs: toG(100, rOhm),
      gStandUs: toG(850, rOhm),
    });
    assert.deepEqual(channels[index + 3], {
      side: 'right',
      channel,
      rOhm,
      gZeroUs: toG(110, rOhm),
      gStandUs: toG(900, rOhm),
    });
  }
  assert.equal(
    standingCalibrationChannels(zero, { ...stand, right: zero.right }),
    null,
  );
});

test('회전, 한쪽 연결 끊김, 수신 공백은 재시도하고 중단은 정리한다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const connection = fakeConnection();
  const controller = new AbortController();
  const measure = () =>
    measureCalibrationStep('lift-left', 3000, {
      connection,
      now: Date.now,
      signal: controller.signal,
    });

  const motion = measure();
  connection.emit('right', 800, [18, 24, 0]);
  assert.deepEqual(await motion, { reason: 'motion' });

  const missing = measure();
  connection.emit('left', 100);
  t.mock.timers.tick(3000);
  assert.deepEqual(await missing, { reason: 'samples' });

  const cancelled = measure();
  controller.abort();
  assert.deepEqual(await cancelled, { reason: 'cancelled' });
  assert.equal(connection.listeners(), 0);

  const dropped = measureCalibrationStep('stand', 3000, { connection });
  connection.disconnect('right');
  assert.deepEqual(await dropped, { reason: 'connection' });
  assert.deepEqual(
    await measureCalibrationStep('stand', 3000, { connection }),
    {
      reason: 'connection',
    },
  );
  assert.equal(connection.listeners(), 0);
});
