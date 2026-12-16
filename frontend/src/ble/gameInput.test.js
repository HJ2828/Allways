import assert from 'node:assert/strict';
import test from 'node:test';
import { createWholeFootLiftDetector, createPartDetector, createStepDetector } from './gameInput.js';

const sample = (heel, inner, outer) => ({ heel, forefootInner: inner, forefootOuter: outer });

test('each foot emits one release on lift and one press on landing', () => {
  const right = createStepDetector();
  const left = createStepDetector();
  assert.equal(right.push(sample(3000, 2300, 2200), 0), null);
  left.push(sample(3000, 2300, 2200), 0);
  assert.equal(right.push(sample(200, 300, 200), 100), null);
  assert.equal(right.push(sample(200, 300, 200), 200), 'release');
  assert.equal(left.active, true);
  assert.equal(right.push(sample(3100, 2300, 2100), 300), null);
  assert.equal(right.push(sample(3100, 2300, 2100), 400), 'press');
  assert.equal(right.push(sample(3100, 2300, 2100), 500), null);
});

test('a foot already lifted at entry can still land', () => {
  const detector = createStepDetector();
  detector.push(sample(200, 300, 200), 0);
  detector.push(sample(2000, 1300, 1000), 100);
  assert.equal(detector.push(sample(2100, 1400, 1000), 200), 'press');
  const residual = createStepDetector();
  residual.push(sample(700, 1000, 1000), 0);
  residual.push(sample(2500, 2000, 1900), 100);
  assert.equal(residual.push(sample(2600, 2100, 2000), 200), 'press');
});

test('whole-foot lift requires forefoot and heel to unload for both feet independently', () => {
  const left = createWholeFootLiftDetector();
  const right = createWholeFootLiftDetector();
  left.push(sample(3000, 2500, 2500), 0);
  right.push(sample(3000, 2500, 2500), 0);
  left.push(sample(500, 2700, 2700), 100);
  assert.equal(left.push(sample(500, 2700, 2700), 200), null);
  left.push(sample(100, 100, 700), 300);
  assert.equal(left.push(sample(100, 100, 700), 400), 'press');
  assert.equal(right.active, false);
  right.push(sample(100, 100, 700), 500);
  assert.equal(right.push(sample(100, 100, 700), 600), 'press');
  left.push(sample(2600, 2500, 2500), 700);
  assert.equal(left.push(sample(2600, 2500, 2500), 800), 'release');
});

test('weight shifts and brief unloading do not create a step', () => {
  const foot = createStepDetector();
  foot.push(sample(3000, 2500, 2500), 0);
  for (const at of [50, 100, 150, 200]) {
    assert.equal(foot.push(sample(900, 2700, 2700), at), null);
    assert.equal(foot.push(sample(2500, 1800, 1700), at + 20), null);
  }
  assert.equal(foot.push(sample(100, 100, 700), 300), null);
  assert.equal(foot.push(sample(3000, 2500, 2500), 350), null);
  assert.equal(foot.active, true);
});

test('fishing forefoot and heel holds follow load shifts and release', () => {
  const front = createPartDetector('forefoot');
  const heel = createPartDetector('heel');
  front.push(sample(3000, 1800, 1800), 0);
  heel.push(sample(3000, 1800, 1800), 0);
  front.push(sample(2500, 2600, 2600), 100);
  assert.equal(front.push(sample(2500, 2600, 2600), 200), true);
  assert.equal(heel.active, false);
  front.push(sample(3000, 1800, 1800), 200);
  assert.equal(front.push(sample(3000, 1800, 1800), 300), false);
  heel.push(sample(4100, 1600, 1600), 300);
  assert.equal(heel.push(sample(4100, 1600, 1600), 400), true);
});
