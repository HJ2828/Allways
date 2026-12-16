import { ble } from './index.js';
import { createFootStateAnalyzer } from './footState.js';

const SIDES = ['left', 'right'];
const emptyFoot = () => ({
  status: 'idle',
  deviceName: null,
  batteryPercent: null,
  charging: null,
  firmwareVersion: null,
  actualSide: null,
  packetFormat: null,
  packets: 0,
  lostPackets: 0,
  lastSequence: null,
  receiveRateHz: 0,
  sampleRateHz: null,
  latestPacket: null,
  packetError: null,
  sensorStatus: ['normal', 'normal', 'normal'],
  footState: null,
  lastPacketAt: null,
  error: null,
});

function gameSample(sample) {
  return {
    pressure: sample.p && {
      heel: sample.p[0],
      forefootInner: sample.p[1],
      forefootOuter: sample.p[2],
    },
    accelerometer: {
      x: sample.acc[0], y: sample.acc[1], z: sample.acc[2],
    },
    gyroscope: {
      x: sample.gyr[0], y: sample.gyr[1], z: sample.gyr[2],
    },
    offsetMs: 0,
  };
}

// Compatibility view for the device, walk, and game screens. All GATT activity
// belongs to main's ble singleton; this object only adapts its data shape.
export function createConnectionCheck({ connection = ble } = {}) {
  let state = { left: emptyFoot(), right: emptyFoot() };
  const listeners = new Set();
  const analyzers = { left: createFootStateAnalyzer(), right: createFootStateAnalyzer() };
  const packetTimes = { left: [], right: [] };
  const sensorEvidence = { left: [0, 0, 0], right: [0, 0, 0] };

  function publish(side, patch) {
    state = { ...state, [side]: { ...state[side], ...patch } };
    listeners.forEach((listener) => listener());
  }

  function sync() {
    const snapshot = connection.getSnapshot();
    for (const side of SIDES) {
      const foot = snapshot[side];
      const previous = state[side];
      const connected = foot.status === 'connected';
      if (previous.status === 'connected' && !connected) {
        analyzers[side].reset();
        sensorEvidence[side] = [0, 0, 0];
        packetTimes[side] = [];
      }
      publish(side, {
        status: foot.status,
        deviceName: foot.deviceName,
        batteryPercent: foot.info?.batteryPercent ?? null,
        charging: foot.info?.charging ?? null,
        firmwareVersion: foot.info?.firmwareCode ?? null,
        actualSide: foot.info?.side ?? null,
        packetFormat: foot.info?.packetFmt ?? null,
        packets: foot.packets,
        lostPackets: foot.lostSamples,
        lastPacketAt: foot.lastPacketAt == null ? null : new Date(foot.lastPacketAt).toISOString(),
        latestPacket: connected ? previous.latestPacket : null,
        lastSequence: connected ? previous.lastSequence : null,
        receiveRateHz: connected ? previous.receiveRateHz : 0,
        sampleRateHz: connected ? foot.info?.sampleRateHz ?? previous.sampleRateHz : null,
        sensorStatus: connected ? previous.sensorStatus : ['normal', 'normal', 'normal'],
        footState: connected ? previous.footState : null,
        error: foot.error,
      });
    }
  }

  connection.subscribe(sync);
  connection.onSamples((side, samples) => {
    if (!samples.length) return;
    const firstAtMs = samples[0].tsMs;
    const adapted = samples.map((sample) => ({
      ...gameSample(sample), offsetMs: sample.tsMs - firstAtMs,
    }));
    let footState = state[side].footState;
    for (let index = 0; index < adapted.length; index++)
      footState = analyzers[side].push(adapted[index], samples[index].tsMs);
    for (const sample of adapted) {
      const values = sample.pressure && [
        sample.pressure.forefootInner, sample.pressure.forefootOuter, sample.pressure.heel,
      ];
      if (!values) continue;
      values.forEach((value, index) => {
        sensorEvidence[side][index] = value < 20 && values.some((other, otherIndex) =>
          otherIndex !== index && other > 300)
          ? Math.min(500, sensorEvidence[side][index] + 1) : 0;
      });
    }
    const pressure = adapted.at(-1).pressure;
    // 라이트(클립)는 압력이 없으므로 압력 기반 접촉 판정을 표시하지 않습니다.
    // IMU 기반 발 상태 판정은 화면 연동 단계에서 별도로 추가합니다.
    if (!pressure) footState = null;
    const sensorStatus = pressure
      ? [pressure.forefootInner, pressure.forefootOuter, pressure.heel].map((value, index) =>
          value >= 4090 ? 'saturated' : sensorEvidence[side][index] >= 500 ? 'broken' : 'normal')
      : ['normal', 'normal', 'normal'];
    packetTimes[side].push(Date.now());
    packetTimes[side] = packetTimes[side].filter((time) => Date.now() - time <= 1000);
    publish(side, {
      latestPacket: {
        kind: pressure ? 'standard' : 'clip',
        formatCode: samples[0].fmt,
        sequence: samples[0].seq,
        receivedAtMs: firstAtMs,
        samples: adapted,
        hex: connection.getSnapshot()[side].lastPacketHex ?? '',
      },
      lastSequence: samples[0].seq,
      receiveRateHz: packetTimes[side].length,
      sensorStatus,
      footState,
    });
  });
  sync();

  return {
    connect: (side) => connection.connectFoot(side),
    reconnect: (side, options) => connection.reconnectFoot(side, options),
    close: (side) => connection.disconnectFoot(side),
    disconnectAll: () => SIDES.forEach((side) => connection.disconnectFoot(side)),
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const deviceConnection = createConnectionCheck();
