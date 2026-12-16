import assert from 'node:assert/strict';
import test from 'node:test';
import { countLostPackets, decodePacket, toHex } from './decoder.js';

function samplePacket() {
  return new Uint8Array([
    0x02, 0xae, 0x04,
    0x1d, 0x0d, 0x52, 0x09, 0xdc, 0x09,
    0x29, 0x00, 0xe9, 0xff, 0x01, 0x08, 0x03, 0x00, 0xfe, 0xff, 0x01, 0x00,
    0x21, 0x0d, 0x4c, 0x09, 0xe3, 0x09,
    0x27, 0x00, 0xe7, 0xff, 0x03, 0x08, 0x02, 0x00, 0xff, 0xff, 0x00, 0x00,
  ]);
}

test('0x02 스탠다드 패킷을 압력·IMU·순번으로 해석한다', () => {
  const packet = decodePacket(samplePacket(), 1234);
  assert.equal(packet.formatCode, 0x02);
  assert.equal(packet.sequence, 1198);
  assert.equal(packet.sampleCount, 2);
  assert.deepEqual(packet.samples[0].pressure, {
    heel: 3357,
    forefootInner: 2386,
    forefootOuter: 2524,
  });
  assert.equal(packet.samples[0].accelerometer.z.toFixed(3), '1.000');
  assert.equal(packet.samples[0].gyroscope.x.toFixed(2), '0.21');
  assert.equal(packet.samples[1].offsetMs, 10);
});

test('패킷 순번 누락과 65535→0 순환을 계산한다', () => {
  assert.equal(countLostPackets(null, 3), 0);
  assert.equal(countLostPackets(10, 13), 2);
  assert.equal(countLostPackets(65535, 0), 0);
});

test('패킷을 Hex 문자열로 변환한다', () => {
  assert.equal(toHex(new Uint8Array([0x02, 0xae, 0x04])), '02 AE 04');
});
