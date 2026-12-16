import {
  DATA_UUID,
  DEVICE_NAMES,
  SERVICE_UUID,
  STATUS_UUID,
} from './uuids.js';
import { countLostPackets, decodePacket } from './decoder.js';
import { createFootStateAnalyzer } from './footState.js';

const INITIAL_FOOT = Object.freeze({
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
  latestPacket: null,
  packetError: null,
  sensorStatus: ['normal', 'normal', 'normal'],
  footState: null,
  lastPacketAt: null,
  error: null,
});

function initialState() {
  return { left: { ...INITIAL_FOOT }, right: { ...INITIAL_FOOT } };
}

function decodeStatus(value) {
  if (!value || value.byteLength < 6) return null;
  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return {
    batteryPercent: bytes[0],
    charging: bytes[1] === 1,
    firmwareVersion: bytes[2],
    actualSide: bytes[3] === 0 ? 'left' : 'right',
    packetFormat: bytes[4],
    measurementRange: bytes[5],
  };
}

function supportsBluetooth(bluetooth) {
  return Boolean(globalThis.isSecureContext && bluetooth);
}

export function createConnectionCheck({ bluetooth = globalThis.navigator?.bluetooth } = {}) {
  let state = initialState();
  const listeners = new Set();
  const links = { left: null, right: null };

  function publish(side, patch) {
    state = { ...state, [side]: { ...state[side], ...patch } };
    listeners.forEach((listener) => listener());
  }

  function setError(side, error) {
    publish(side, {
      status: 'error',
      error: error?.message ?? '인솔에 연결하지 못했어요.',
    });
  }

  async function open(side, device) {
    const link = {
      device,
      data: null,
      status: null,
      previousSequence: null,
      packetTimes: [],
      analyzer: createFootStateAnalyzer(),
      sensorEvidence: [0, 0, 0],
    };
    links[side] = link;
    const onDisconnected = () => {
      if (links[side] !== link) return;
      publish(side, { status: 'disconnected' });
    };
    const onData = (event) => {
      if (links[side] !== link) return;
      const receivedAtMs =
        typeof performance === 'undefined'
          ? Date.now()
          : performance.timeOrigin + performance.now();
      try {
        const packet = decodePacket(event.target.value, receivedAtMs);
        const lostPackets = countLostPackets(link.previousSequence, packet.sequence);
        link.previousSequence = packet.sequence;
        link.packetTimes.push(receivedAtMs);
        link.packetTimes = link.packetTimes.filter((time) => receivedAtMs - time <= 1000);
        let analyzedState = state[side].footState;
        for (const sample of packet.samples)
          analyzedState = link.analyzer.push(sample, receivedAtMs + sample.offsetMs);
        for (const sample of packet.samples) {
          const values = sample.pressure && [sample.pressure.forefootInner, sample.pressure.forefootOuter, sample.pressure.heel];
          if (!values) continue;
          values.forEach((value, index) => {
            if (value < 20 && values.some((other, otherIndex) => otherIndex !== index && other > 300))
              link.sensorEvidence[index] = Math.min(500, link.sensorEvidence[index] + 1);
            else link.sensorEvidence[index] = 0;
          });
        }
        const latestPressure = packet.samples.at(-1)?.pressure;
        const sensorStatus = latestPressure
          ? [latestPressure.forefootInner, latestPressure.forefootOuter, latestPressure.heel].map((value, index) =>
              value >= 4090 ? 'saturated' : link.sensorEvidence[index] >= 500 ? 'broken' : 'normal')
          : ['normal', 'normal', 'normal'];
        publish(side, {
          packets: state[side].packets + 1,
          lostPackets: state[side].lostPackets + lostPackets,
          lastSequence: packet.sequence,
          receiveRateHz: link.packetTimes.length,
          latestPacket: packet,
          footState: analyzedState,
          sensorStatus,
          lastPacketAt: new Date(receivedAtMs).toISOString(),
          packetError: null,
        });
      } catch (error) {
        publish(side, { packetError: error.message });
      }
    };
    const onStatus = (event) => {
      if (links[side] !== link) return;
      const info = decodeStatus(event.target.value);
      if (info) publish(side, info);
    };

    link.onDisconnected = onDisconnected;
    link.onData = onData;
    link.onStatus = onStatus;
    device.addEventListener('gattserverdisconnected', onDisconnected);

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    link.data = await service.getCharacteristic(DATA_UUID);
    link.status = await service.getCharacteristic(STATUS_UUID);

    link.data.addEventListener('characteristicvaluechanged', onData);
    link.status.addEventListener('characteristicvaluechanged', onStatus);
    await link.data.startNotifications();

    const firstStatus = decodeStatus(await link.status.readValue());
    if (firstStatus) publish(side, firstStatus);
    await link.status.startNotifications();

    const actualSide = firstStatus?.actualSide;
    if (actualSide && actualSide !== side) {
      await close(side);
      throw new Error(
        `선택한 ${side === 'left' ? '왼발' : '오른발'} 기기와 실제 좌우가 다릅니다.`,
      );
    }

    publish(side, {
      status: 'connected',
      deviceName: device.name ?? DEVICE_NAMES[side][0],
      error: null,
    });
  }

  async function connect(side) {
    if (!DEVICE_NAMES[side]) return;
    if (!supportsBluetooth(bluetooth)) {
      setError(side, new Error('HTTPS 또는 지원되는 Chrome에서 열어 주세요.'));
      return;
    }

    publish(side, { status: 'connecting', error: null });
    try {
      const device = await bluetooth.requestDevice({
        filters: DEVICE_NAMES[side].map((name) => ({ name })),
        optionalServices: [SERVICE_UUID],
      });
      await open(side, device);
    } catch (error) {
      if (links[side]) await close(side);
      if (error?.name === 'NotFoundError') {
        publish(side, { status: 'idle', error: null });
        return;
      }
      setError(side, error);
    }
  }

  function close(side) {
    const link = links[side];
    if (!link) return;
    links[side] = null;
    link.data?.removeEventListener(
      'characteristicvaluechanged',
      link.onData,
    );
    link.status?.removeEventListener(
      'characteristicvaluechanged',
      link.onStatus,
    );
    link.device.removeEventListener(
      'gattserverdisconnected',
      link.onDisconnected,
    );
    link.device.gatt?.disconnect();
    publish(side, { ...INITIAL_FOOT, status: 'idle' });
  }

  function disconnectAll() {
    ['left', 'right'].forEach(close);
  }

  return {
    connect,
    close,
    disconnectAll,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const deviceConnection = createConnectionCheck();
