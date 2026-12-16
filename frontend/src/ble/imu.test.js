import test from 'node:test';
import assert from 'node:assert/strict';
import { createImuMotionDetector, createImuStepDetector, createPitchHoldDetector } from './imu.js';

function sample(x, z = 1, gyroY = 0) {
  return {
    accelerometer: { x, y: 0, z },
    gyroscope: { x: 0, y: gyroY, z: 0 },
  };
}

function calibrate(detector) {
  for (let index = 0; index < 45; index += 1)
    detector.push(sample(0), index * 20);
}

test('light IMU pitch input recognizes positive pitch as forefoot hold', () => {
    const detector = createPitchHoldDetector('forefoot');
    calibrate(detector);
    let result = false;
    for (let index = 0; index < 60; index += 1)
      result = detector.push(sample(0.45), 1000 + index * 20);
    assert.equal(result, true);
    assert.equal(detector.active, true);
    for (let index = 0; index < 60; index += 1)
      result = detector.push(sample(0.05), 2200 + index * 20);
    assert.equal(result, false);
});

test('light IMU pitch input recognizes negative pitch as heel hold', () => {
    const detector = createPitchHoldDetector('heel');
    calibrate(detector);
    let result = false;
    for (let index = 0; index < 60; index += 1)
      result = detector.push(sample(-0.35), 1000 + index * 20);
    assert.equal(result, true);
    assert.equal(detector.active, true);
});

test('light IMU walking emits one press after lift and landing', () => {
  const detector = createImuStepDetector({ neutralPitchDeg: 0 });
  for (let index = 0; index < 45; index += 1)
    detector.push(sample(0), index * 20);
  let pressCount = 0;
  for (let index = 0; index < 12; index += 1)
    pressCount += detector.push(sample(0.35), 1000 + index * 20) === 'press' ? 1 : 0;
  for (let index = 0; index < 12; index += 1)
    pressCount += detector.push(sample(0, index === 0 ? 1.2 : 1), 1300 + index * 20) === 'press' ? 1 : 0;
  assert.equal(pressCount, 1);
});

test('sideways rotation without pitch excursion is not a step', () => {
  const detector = createImuStepDetector({ neutralPitchDeg: 0 });
  for (let index = 0; index < 45; index += 1)
    detector.push(sample(0), index * 20);
  let count = 0;
  for (let index = 0; index < 20; index += 1) {
    count += detector.push({
      accelerometer: { x: 0, y: 0.5, z: 0.86 },
      gyroscope: { x: 20, y: 0, z: 0 },
    }, 1000 + index * 20) === 'press' ? 1 : 0;
  }
  assert.equal(count, 0);
});

test('game measurement lift detector accepts a small pitch lift and waits for landing', () => {
  const detector = createImuMotionDetector({
    neutralPitchDeg: 0,
    liftStartDeg: 5,
    liftReleaseDeg: 2.5,
    confirmMs: 60,
  });
  let lifted = null;
  for (let index = 0; index < 6; index += 1)
    lifted ||= detector.push(sample(0.1), 1000 + index * 20);
  assert.equal(lifted, 'release');
  assert.equal(detector.status, 'up');
  assert.equal(detector.push(sample(0.1), 1140), null);
  let landed = null;
  for (let index = 0; index < 6; index += 1)
    landed ||= detector.push(sample(0), 1300 + index * 20);
  assert.equal(landed, 'press');
});

test('light IMU step treats return to neutral as landing without impact', () => {
  const detector = createImuStepDetector({ neutralPitchDeg: 0 });
  for (let index = 0; index < 45; index += 1)
    detector.push(sample(0), index * 20);
  for (let index = 0; index < 8; index += 1)
    detector.push(sample(0.2), 1000 + index * 20);
  let press = null;
  for (let index = 0; index < 8; index += 1)
    press ||= detector.push(sample(0), 1300 + index * 20);
  assert.equal(press, 'press');
});

test('light IMU step accepts a landing impact after the foot was lifted', () => {
  const detector = createImuStepDetector({ neutralPitchDeg: 0 });
  for (let index = 0; index < 45; index += 1)
    detector.push(sample(0), index * 20);
  for (let index = 0; index < 8; index += 1)
    detector.push(sample(0.2), 1000 + index * 20);
  const landed = detector.push({
    accelerometer: { x: 0.12, y: 0, z: 1.2 },
    gyroscope: { x: 0, y: 20, z: 0 },
  }, 1300);
  assert.equal(landed, 'press');
});
