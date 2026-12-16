const FORMAT_SPEC = Object.freeze({
  0x01: { kind: 'standard', sampleCount: 1, sampleBytes: 15, intervalMs: 20 },
  0x02: { kind: 'standard', sampleCount: 2, sampleBytes: 18, intervalMs: 10 },
  0x04: { kind: 'standard', sampleCount: 4, sampleBytes: 18, intervalMs: 5 },
  0x11: { kind: 'clip', sampleCount: 1, sampleBytes: 12, intervalMs: 20 },
  0x12: { kind: 'clip', sampleCount: 2, sampleBytes: 12, intervalMs: 10 },
  0x14: { kind: 'clip', sampleCount: 4, sampleBytes: 12, intervalMs: 5 },
});

function asDataView(value) {
  if (value instanceof DataView) return value;
  if (value instanceof ArrayBuffer)
    return new DataView(value);
  if (ArrayBuffer.isView(value))
    return new DataView(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError('BLE 데이터는 DataView여야 합니다.');
}

export function toHex(value) {
  const view = asDataView(value);
  return Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
    .map((byte) => byte.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

function readSample(view, offset, format) {
  const pressure =
    format.kind === 'standard'
      ? format.sampleBytes === 15
        ? {
            heel: view.getUint8(offset) * 16,
            forefootInner: view.getUint8(offset + 1) * 16,
            forefootOuter: view.getUint8(offset + 2) * 16,
          }
        : {
            heel: view.getUint16(offset, true),
            forefootInner: view.getUint16(offset + 2, true),
            forefootOuter: view.getUint16(offset + 4, true),
          }
      : null;
  const imuOffset = offset + (pressure ? (format.sampleBytes === 15 ? 3 : 6) : 0);
  return {
    pressure,
    accelerometer: {
      x: view.getInt16(imuOffset, true) * 0.000488,
      y: view.getInt16(imuOffset + 2, true) * 0.000488,
      z: view.getInt16(imuOffset + 4, true) * 0.000488,
    },
    gyroscope: {
      x: view.getInt16(imuOffset + 6, true) * 0.07,
      y: view.getInt16(imuOffset + 8, true) * 0.07,
      z: view.getInt16(imuOffset + 10, true) * 0.07,
    },
  };
}

export function decodePacket(value, receivedAtMs = Date.now()) {
  const view = asDataView(value);
  if (view.byteLength < 3) throw new Error('BLE 패킷이 너무 짧습니다.');

  const formatCode = view.getUint8(0);
  const format = FORMAT_SPEC[formatCode];
  if (!format) throw new Error(`지원하지 않는 패킷 형식입니다: 0x${formatCode.toString(16)}`);

  const expectedLength = 3 + format.sampleCount * format.sampleBytes;
  if (view.byteLength !== expectedLength) {
    throw new Error(
      `패킷 길이가 맞지 않습니다. 현재 ${view.byteLength}바이트, 예상 ${expectedLength}바이트`,
    );
  }

  const samples = Array.from({ length: format.sampleCount }, (_, index) => ({
    ...readSample(view, 3 + index * format.sampleBytes, format),
    offsetMs: index * format.intervalMs,
  }));

  return {
    formatCode,
    kind: format.kind,
    sequence: view.getUint16(1, true),
    sampleCount: format.sampleCount,
    intervalMs: format.intervalMs,
    samples,
    receivedAtMs,
    hex: toHex(view),
  };
}

export function countLostPackets(previousSequence, currentSequence) {
  if (previousSequence == null) return 0;
  const difference = (currentSequence - previousSequence + 65536) % 65536;
  return difference > 0 ? difference - 1 : 0;
}
