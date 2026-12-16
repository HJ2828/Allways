import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearMyWalkBaseline, createStandingCapture, getMyWalkBaseline,
  isWholeFootLifted, matchesStandingPose, saveMyWalkBaseline,
} from './myWalkMeasurement.js';

test('standing capture requires stable samples from both feet and stays local', () => {
  clearMyWalkBaseline();
  const capture = createStandingCapture();
  for (let at = 0; at <= 1500; at += 100) {
    capture.push('left', [{ p: [2400 + (at % 200), 2200, 2100] }], at);
    capture.push('right', [{ p: [2500, 2300, 2000] }], at);
  }
  const baseline = capture.baseline(1500);
  assert.deepEqual(baseline.left, [2450, 2200, 2100]);
  assert.deepEqual(baseline.right, [2500, 2300, 2000]);
  assert.equal(saveMyWalkBaseline(baseline), true);
  assert.deepEqual(getMyWalkBaseline('left'), baseline.left);
  capture.reset('left');
  assert.equal(getMyWalkBaseline('left'), null);
});

test('whole-foot lift rejects weight shifts and accepts two unloaded channels', () => {
  const baseline = [2500, 2300, 2000];
  assert.equal(isWholeFootLifted([2300, 1800, 1900], baseline), false);
  assert.equal(isWholeFootLifted([150, 200, 180], baseline), true);
  assert.equal(isWholeFootLifted([100, 2000, 1800], baseline), false);
});

test('standing poses require pressure distribution to change from standing', () => {
  const baseline = [2500, 2300, 2000];
  assert.equal(matchesStandingPose('tiptoe', [500, 2400, 2200], baseline), true);
  assert.equal(matchesStandingPose('heel', [2600, 500, 400], baseline), true);
  assert.equal(matchesStandingPose('outer', [2100, 800, 2200], baseline), true);
  for (const pose of ['tiptoe', 'heel', 'outer'])
    assert.equal(matchesStandingPose(pose, baseline, baseline), false);
});
