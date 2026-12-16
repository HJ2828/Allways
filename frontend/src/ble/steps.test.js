import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStepDetector } from './steps.js';
import { STEP_RULES } from './config.js';
import { toWireStep } from './sync.js';
import { makeWave } from './wave.js';

// 연결 직후 1.5초는 기준선만 모으므로 첫 걸음은 그 뒤에 시작합니다.
const START = 2500;
// lostAt: { 샘플 위치: 그 앞에서 빠진 샘플 수 } (또는 위치 하나, 빠진 수 2)
const run = (samples, lostAt = {}) => {
  const lost = typeof lostAt === 'number' ? { [lostAt]: 2 } : lostAt;
  const detector = createStepDetector('left');
  const out = [];
  for (let i = 0; i < samples.length; i += 2) {
    out.push(...detector.push(samples.slice(i, i + 2), lost[i] ?? 0));
  }
  out.push(...detector.interrupt());
  return out;
};
const walk = (first, n = 4, stance = 700, stride = 1200) =>
  Array.from({ length: n }, (_, i) => ({
    at: START + i * stride,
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
  assert.equal(a.contactAt, 1700000000000 + START);
  assert.equal(a.stanceMs, 700);
  assert.equal(a.strideMs, 1200);
  assert.equal(a.swingMs, 500);
  assert.equal(b.contactAt - a.contactAt, 1200);
  assert.ok(a.isValid && b.isValid);
  assert.ok(a.peak.h > 2000 && a.peak.m1 > 1000 && a.peak.m5 > 1000);
  assert.ok(a.sum.h > a.peak.h && a.sum.m1 > a.peak.m1); // 닿은 동안 여러 샘플의 합
});

test('마지막 걸음은 주기를 몰라도 디딘 시간이 범위 안이면 유효 (stride 비움)', () => {
  const steps = run(makeWave({ steps: walk('heel') }));
  const last = steps.at(-1);
  assert.equal(last.strideMs, null);
  assert.equal(last.swingMs, null);
  assert.equal(last.isValid, true);
  assert.equal(last.stanceMs, 700);
  assert.equal(toWireStep(last).stride_ms, null);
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

test('짧은 샘플 결손(연속 3개 이하, 걸음 전체 5개 이하)은 유효 유지, 더 길면 무효', () => {
  const samples = makeWave({ steps: walk('heel') });
  // 두 번째 걸음(2500+1200=3700ms~4400ms, 샘플 370~440) 가운데에서 유실
  assert.deepEqual(
    run(samples, { 400: 2 }).map((s) => s.isValid),
    [true, true, true, true],
  );
  assert.deepEqual(
    run(samples, { 400: 3 }).map((s) => s.isValid),
    [true, true, true, true],
  );
  assert.deepEqual(
    run(samples, { 400: 4 }).map((s) => s.isValid),
    [true, false, true, true],
  ); // 연속 4개
  assert.deepEqual(
    run(samples, { 380: 3, 400: 3 }).map((s) => s.isValid),
    [true, false, true, true],
  ); // 연속은 3개씩이지만 걸음 전체 6개
});

test('닿은 채로 연결이 끊긴 걸음은 디딘 시간을 몰라 무효', () => {
  const detector = createStepDetector('left');
  detector.push(makeWave({ steps: walk('heel', 1) }).slice(0, 300), 0);
  const [step] = detector.interrupt();
  assert.equal(step.stanceMs, null);
  assert.equal(step.isValid, false);
});

test('유효 범위 밖: 너무 짧은 닿음, 너무 긴 간격', () => {
  const short = run(makeWave({ steps: walk('heel', 3, 100) }));
  assert.ok(short.every((s) => !s.isValid)); // stance 100ms < 200ms
  const slow = run(makeWave({ steps: walk('heel', 3, 700, 5000) }));
  assert.equal(slow[0].strideMs, 5000);
  assert.equal(slow[0].isValid, false); // stride 5000ms > 4500ms
  const slowOk = run(makeWave({ steps: walk('heel', 3, 700, 3000) }));
  assert.equal(slowOk[0].isValid, true); // 느린 걸음 stride 3000ms 는 유효
  const fast = run(makeWave({ steps: walk('heel', 3, 300, 400) }));
  assert.equal(fast[0].isValid, false); // stride 400ms < 600ms
});

test('떨어진 뒤 압력이 조금 남아도 가짜 걸음이 생기지 않음', () => {
  const samples = makeWave({ steps: walk('heel', 2) });
  // 각 걸음 직후 100ms 동안 약한 잔류 압력(adc 350)
  for (const s of samples) {
    const x = (s.tsMs - 1700000000000 - START) % 1200;
    if (s.tsMs >= 1700000000000 + START && x >= 700 && x < 800)
      s.p = [350, 0, 0];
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
  const wave = makeWave({ steps: walk('heel', 1), side: 'right' }).slice(
    0,
    300,
  ); // 닿은 채로 끊김
  detector.push(wave);
  const out = detector.interrupt();
  assert.equal(out.length, 1);
  assert.equal(out[0].side, 'R');
  assert.equal(out[0].isValid, false);
  assert.equal(out[0].stanceMs, null);
  assert.equal(out[0].swingMs, null);
});

// ── 움직이는 기준선 ─────────────────────────────────────────────────────────────
// 발을 들어도 한 채널(M5)이 깔창 눌림으로 계속 adc 700 정도 남는 경우
const withFloor = (samples, floor) =>
  samples.map((s) => ({
    ...s,
    p: s.p.map((v, i) => (i === 2 ? Math.max(v, floor) : v)),
  }));

test('한 채널의 바닥값이 높아도 걸음이 나뉘고, 착지 유형이 앞꿈치로 쏠리지 않음', () => {
  const steps = run(withFloor(makeWave({ steps: walk('heel') }), 700));
  assert.equal(steps.length, 4);
  assert.ok(
    steps.slice(0, 3).every((s) => s.isValid && s.strikeType === 'heel'),
  );
  assert.equal(steps[0].stanceMs, 700);
  assert.equal(steps[0].strideMs, 1200);
});

test('가만히 서 있으면(변화 폭이 작음) 걸음으로 세지 않음', () => {
  const still = makeWave({
    steps: [{ at: 0, stance: 8000, first: 'both' }],
    tail: 0,
  }).map((s) => ({
    ...s,
    p: [2000, 2000, 2000], // 일정하게 눌린 채로 서 있음
  }));
  assert.equal(run(still).length, 0);
});

test('연결 직후 1.5초는 기준선만 모으고 걸음으로 세지 않음', () => {
  const early = run(
    makeWave({ steps: [{ at: 500, stance: 700, first: 'heel' }] }),
  );
  assert.equal(early.length, 0);
});

// ── 실제 걸음 20초 구간 (회귀 시험) ────────────────────────────────────────────
// 실제 기록의 20초 구간에서 가명·시각·가속도를 지우고 압력 값을 10 단위, 회전 크기를 5 단위로 어림한 작은 고정 데이터입니다.
// 정확한 걸음 수를 맞추는 시험이 아니라, 판정이 실제 걸음 모양에서 크게 어긋나지 않는지 범위로 확인합니다.
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/walk20s.json', import.meta.url), 'utf-8'),
);
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

for (const side of ['left', 'right']) {
  test(`실제 걸음 20초 구간(${side}): 걸음 수·시간·착지 유형이 걸음답게 나옴`, () => {
    const samples = fixture[side].map((p, i) => ({
      side,
      tsMs: 1700000000000 + i * 10,
      seq: i,
      fmt: 2,
      p,
      acc: [0, 0, 0],
      gyr: [fixture.gyr[side][i], 0, 0], // 회전 크기만 (방향은 지움)
    }));
    const detector = createStepDetector(side);
    const steps = [];
    for (let i = 0; i < samples.length; i += 2)
      steps.push(...detector.push(samples.slice(i, i + 2), 0));
    steps.push(...detector.interrupt());
    const valid = steps.filter((s) => s.isValid);
    assert.ok(steps.length >= 12 && steps.length <= 17, `걸음 ${steps.length}`);
    assert.ok(valid.length / steps.length >= 0.8);
    const stride = median(valid.map((s) => s.strideMs));
    const stance = median(valid.map((s) => s.stanceMs));
    const swing = median(valid.map((s) => s.swingMs));
    assert.ok(stride >= 1100 && stride <= 1500, `주기 ${stride}`);
    assert.ok(stance >= 650 && stance <= 900, `디딘 시간 ${stance}`);
    assert.ok(swing >= 350 && swing <= 650, `공중 시간 ${swing}`);
    assert.ok(
      valid.filter((s) => s.strikeType === 'heel').length / valid.length >= 0.7,
    );
    assert.deepEqual(
      steps.map((s) => s.stepNo),
      steps.map((_, i) => i + 1),
    );
  });
}

// 제자리 체중 이동: 압력만 1.4초 주기로 흔들리고 회전은 0 → 걸음 0
function sway(gyro) {
  const samples = [];
  for (let i = 0; i < 3000; i++) {
    const phase = (i % 140) / 140;
    const on = phase < 0.55;
    samples.push({
      side: 'left',
      tsMs: 1700000000000 + i * 10,
      seq: i,
      fmt: 2,
      p: on ? [3200, 3000, 3000] : [800, 1000, 1000],
      acc: [0, 0, 0],
      gyr: [gyro, 0, 0],
    });
  }
  return samples;
}

test('압력만 흔들리고 회전이 0인 30초는 걸음으로 세지 않음', () => {
  const detector = createStepDetector('left');
  const steps = [...detector.push(sway(0), 0), ...detector.interrupt()];
  assert.equal(steps.length, 0);
});

test('같은 압력 흔들림이라도 회전이 기준 이상이면 걸음으로 셈', () => {
  const detector = createStepDetector('left');
  const steps = [...detector.push(sway(100), 0), ...detector.interrupt()];
  assert.ok(steps.length > 10, `걸음 ${steps.length}`);
});

test('착지 유형 방식은 STEP_RULES.strikeMethod 로 고름 (기본 recent3s, median10도 같은 합성 걸음을 구분)', () => {
  assert.equal(STEP_RULES.strikeMethod, 'recent3s');
  for (const strikeMethod of ['recent3s', 'median10']) {
    const rules = { ...STEP_RULES, strikeMethod };
    for (const [first, expected] of [
      ['heel', 'heel'],
      ['fore', 'forefoot'],
    ]) {
      const detector = createStepDetector('left', { rules });
      const out = [];
      const samples = makeWave({ steps: walk(first, 8) });
      for (let i = 0; i < samples.length; i += 2)
        out.push(...detector.push(samples.slice(i, i + 2), 0));
      out.push(...detector.interrupt());
      assert.ok(
        out.every((s) => s.strikeType === expected),
        `${strikeMethod} ${first}`,
      );
    }
  }
});
