import test from 'node:test';
import assert from 'node:assert/strict';
import { createPacketDecoder, makeDecoder, toG } from './decoder.js';
import { parseStatus } from './status.js';

const view = (bytes) => new DataView(Uint8Array.from(bytes).buffer);
const zeros = (n) => new Array(n).fill(0);

// 설명서 "계산 예시" 첫 샘플 18바이트 (압력 3300·2800·2600, 가속도 −315·−13·−2014, 자이로 4·−44·4)
const EXAMPLE_SAMPLE = [
  0xe4, 0x0c, 0xf0, 0x0a, 0x28, 0x0a, 0xc5, 0xfe, 0xf3, 0xff, 0x22, 0xf8, 0x04,
  0x00, 0xd4, 0xff, 0x04, 0x00,
];
const example = () => view([0x02, 0x02, 0x01, ...EXAMPLE_SAMPLE, ...zeros(18)]); // fmt 0x02, 순번 258

const round = (value, digits) => Number(value.toFixed(digits));

test('설명서 계산 예시: 압력·가속도·자이로', () => {
  const { samples, lost } = makeDecoder('L')(example());
  assert.equal(samples.length, 2);
  assert.equal(lost, 0);
  const first = samples[0];
  assert.deepEqual(first.p, [3300, 2800, 2600]);
  assert.deepEqual(
    first.acc.map((v) => round(v, 3)),
    [-0.154, -0.006, -0.983],
  );
  assert.deepEqual(
    first.gyr.map((v) => round(v, 2)),
    [0.28, -3.08, 0.28],
  );
  assert.equal(first.side, 'L');
  assert.ok(Math.abs(samples[1].t - first.t - 10) < 1e-6); // 100Hz → 10ms 간격
});

test('ts_ms는 performance.timeOrigin + 샘플 시각, seq·fmt를 함께 돌려줌', () => {
  const before = performance.timeOrigin + performance.now();
  const { samples } = createPacketDecoder('left')(example());
  const after = performance.timeOrigin + performance.now();
  assert.ok(samples[0].tsMs >= before && samples[0].tsMs <= after);
  assert.equal(samples[0].seq, 258);
  assert.equal(samples[0].fmt, 0x02);
  assert.ok(Math.abs(samples[1].tsMs - samples[0].tsMs - 10) < 1e-3);
  assert.equal(samples[0].side, 'left');
});

test('fmt 0x01(50Hz): 압력 1바이트 × 16, 패킷 18바이트', () => {
  const sample = [200, 100, 50, ...EXAMPLE_SAMPLE.slice(6)];
  const dv = view([0x01, 0x05, 0x00, ...sample]);
  assert.equal(dv.byteLength, 18);
  const { samples } = makeDecoder('R')(dv);
  assert.equal(samples.length, 1);
  assert.deepEqual(samples[0].p, [3200, 1600, 800]);
  assert.deepEqual(
    samples[0].acc.map((v) => round(v, 3)),
    [-0.154, -0.006, -0.983],
  );
});

test('fmt 0x04(200Hz): 샘플 4개, 패킷 75바이트, 5ms 간격', () => {
  const dv = view([
    0x04,
    0x00,
    0x00,
    ...EXAMPLE_SAMPLE,
    ...EXAMPLE_SAMPLE,
    ...EXAMPLE_SAMPLE,
    ...EXAMPLE_SAMPLE,
  ]);
  assert.equal(dv.byteLength, 75);
  const { samples } = makeDecoder('L')(dv);
  assert.equal(samples.length, 4);
  assert.ok(Math.abs(samples[3].t - samples[0].t - 15) < 1e-6);
});

test('클립 fmt 0x14: 압력 없음(p = null), 샘플 12바이트', () => {
  const imu = EXAMPLE_SAMPLE.slice(6);
  const { samples } = makeDecoder('L')(
    view([0x14, 0x00, 0x00, ...imu, ...imu, ...imu, ...imu]),
  );
  assert.equal(samples.length, 4);
  assert.equal(samples[0].p, null);
  assert.deepEqual(
    samples[0].gyr.map((v) => round(v, 2)),
    [0.28, -3.08, 0.28],
  );
});

test('순번이 건너뛰면 샘플 단위로 유실을 셈', () => {
  const decode = makeDecoder('L');
  const packet = (seq) => view([0x02, seq & 0xff, seq >> 8, ...zeros(36)]);
  assert.equal(decode(packet(10)).lost, 0);
  assert.equal(decode(packet(11)).lost, 0);
  assert.equal(decode(packet(14)).lost, 2 * 2); // 12·13번 두 패킷 × 샘플 2개
});

test('순번이 65535에서 0으로 돌아가도 유실이 아님', () => {
  const decode = makeDecoder('L');
  const packet = (seq) => view([0x02, seq & 0xff, seq >> 8, ...zeros(36)]);
  decode(packet(65535));
  assert.equal(decode(packet(0)).lost, 0);
});

test('중간에 fmt가 바뀌어도 새 형식으로 해석', () => {
  const decode = createPacketDecoder('left');
  decode(example());
  const { samples } = decode(
    view([0x01, 0x03, 0x00, 10, 10, 10, ...EXAMPLE_SAMPLE.slice(6)]),
  );
  assert.equal(samples.length, 1);
  assert.equal(samples[0].fmt, 0x01);
  assert.deepEqual(samples[0].p, [160, 160, 160]);
});

test('길이가 맞지 않거나 모르는 fmt는 빈 결과', () => {
  const decode = makeDecoder('L');
  assert.deepEqual(decode(view([0x02, 0, 0, ...zeros(20)])), {
    samples: [],
    lost: 0,
  });
  assert.deepEqual(decode(view([0x7f, 0, 0, ...zeros(18)])), {
    samples: [],
    lost: 0,
  });
});

test('toG: 50 미만은 0, 4094로 제한, 저항에 반비례', () => {
  assert.equal(toG(49, 2200), 0);
  assert.ok(toG(2800, 2200) > toG(2600, 2200));
  assert.equal(toG(4095, 2200), toG(4094, 2200));
  assert.ok(Math.abs(toG(2800, 2200) / toG(2600, 2200) - 1.24) < 0.03); // 설명서: 약 1.24
  assert.ok(Math.abs(toG(2000, 4400) * 2 - toG(2000, 2200)) < 1e-9);
});

test('기기 상태: 5A 00 32 00 02 01', () => {
  const info = parseStatus(view([0x5a, 0x00, 0x32, 0x00, 0x02, 0x01]));
  assert.equal(info.batteryPercent, 90);
  assert.equal(info.charging, false);
  assert.equal(info.firmware, '3.2');
  assert.equal(info.side, 'left');
  assert.equal(info.packetFmt, 0x02);
  assert.equal(info.sampleRateHz, 100);
  assert.equal(info.rangeCode, 1);
  assert.equal(parseStatus(view([0x5a, 0x00])), null);
});

test('라이트 기기 상태: 200Hz 형식 0x14', () => {
  const info = parseStatus(view([0x57, 0x00, 0x01, 0x01, 0x14, 0x01]));
  assert.equal(info.batteryPercent, 87);
  assert.equal(info.charging, false);
  assert.equal(info.firmwareCode, 0x01);
  assert.equal(info.side, 'right');
  assert.equal(info.packetFmt, 0x14);
  assert.equal(info.sampleRateHz, 200);
});
