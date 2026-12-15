import test from 'node:test';
import assert from 'node:assert/strict';
import { createStepDetector } from './steps.js';
import { makeWave } from './wave.js';

const run = (samples, lostAtIndex) => {
  const detector = createStepDetector('left');
  const out = [];
  for (let i = 0; i < samples.length; i += 2) {
    out.push(
      ...detector.push(samples.slice(i, i + 2), lostAtIndex === i ? 2 : 0),
    );
  }
  out.push(...detector.interrupt());
  return out;
};
const walk = (first, n = 4, stance = 700, stride = 1200) =>
  Array.from({ length: n }, (_, i) => ({
    at: 500 + i * stride,
    stance,
    first,
  }));

test('뒤꿈치 착지 걸음: 걸음 수·시간·착지 유형', () => {
  const steps = run(makeWave({ steps: walk('heel') }));
  assert.equal(steps.length, 4);
  assert.deepEqual(
    steps.map((s) => s.stepNo),
    [1, 2, 3, 4],
  );
  assert.ok(steps.every((s) => s.side === 'L' && s.strikeType === 'heel'));
  const [a, b] = steps;
  assert.equal(a.contactAt, 1700000000500);
  assert.equal(a.stanceMs, 700);
  assert.equal(a.strideMs, 1200);
  assert.equal(a.swingMs, 500);
  assert.equal(b.contactAt - a.contactAt, 1200);
  assert.ok(a.isValid && b.isValid);
  assert.ok(a.peak.h > 2000 && a.peak.m1 > 1000 && a.peak.m5 > 1000);
  assert.ok(a.sum.h > a.peak.h && a.sum.m1 > a.peak.m1); // 닿은 동안 여러 샘플의 합
});

test('마지막 걸음은 다음 닿음이 없어 무효 (stride 없음)', () => {
  const steps = run(makeWave({ steps: walk('heel') }));
  const last = steps.at(-1);
  assert.equal(last.strideMs, null);
  assert.equal(last.swingMs, null);
  assert.equal(last.isValid, false);
  assert.equal(last.stanceMs, 700);
});

test('앞꿈치 착지와 동시 착지(unclear)', () => {
  assert.ok(
    run(makeWave({ steps: walk('fore') })).every(
      (s) => s.strikeType === 'forefoot',
    ),
  );
  assert.ok(
    run(makeWave({ steps: walk('both') })).every(
      (s) => s.strikeType === 'unclear',
    ),
  );
  const near = run(makeWave({ steps: walk('late-heel') })); // 앞발이 100ms 늦게 → 뒤꿈치 먼저
  assert.ok(near.every((s) => s.strikeType === 'heel'));
});

test('샘플 유실이 있는 걸음은 무효, 다른 걸음은 유지', () => {
  const samples = makeWave({ steps: walk('heel') });
  // 두 번째 걸음(500+1200=1700ms 근처, 샘플 170~240) 가운데에서 유실
  const steps = run(samples, 200);
  assert.deepEqual(
    steps.map((s) => s.isValid),
    [true, false, true, false],
  );
});

test('유효 범위 밖: 너무 짧은 닿음, 너무 긴 간격', () => {
  const short = run(makeWave({ steps: walk('heel', 3, 100) }));
  assert.ok(short.every((s) => !s.isValid)); // stance 100ms < 200ms
  const slow = run(makeWave({ steps: walk('heel', 3, 700, 3000) }));
  assert.equal(slow[0].strideMs, 3000);
  assert.equal(slow[0].isValid, false); // stride 3000ms > 2500ms
  const fast = run(makeWave({ steps: walk('heel', 3, 300, 400) }));
  assert.equal(fast[0].isValid, false); // stride 400ms < 600ms
});

test('떨어진 뒤 압력이 조금 남아도 가짜 걸음이 생기지 않음', () => {
  const samples = makeWave({ steps: walk('heel', 2) });
  // 각 걸음 직후 100ms 동안 약한 잔류 압력(adc 350)
  for (const s of samples) {
    const x = (s.tsMs - 1700000000500) % 1200;
    if (s.tsMs >= 1700000000500 && x >= 700 && x < 800) s.p = [350, 0, 0];
  }
  assert.equal(run(samples).length, 2);
});

test('클립 샘플(압력 없음)은 무시하고, interrupt는 진행 중 걸음을 무효로 닫음', () => {
  const detector = createStepDetector('right');
  assert.deepEqual(
    detector.push([
      {
        side: 'right',
        tsMs: 1,
        seq: 0,
        fmt: 0x14,
        p: null,
        acc: [0, 0, 0],
        gyr: [0, 0, 0],
      },
    ]),
    [],
  );
  const wave = makeWave({ steps: walk('heel', 1), side: 'right' }).slice(0, 80); // 닿은 채로 끊김
  detector.push(wave);
  const out = detector.interrupt();
  assert.equal(out.length, 1);
  assert.equal(out[0].side, 'R');
  assert.equal(out[0].isValid, false);
  assert.equal(out[0].stanceMs, null);
  assert.equal(out[0].swingMs, null);
});
