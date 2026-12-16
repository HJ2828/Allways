import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from './connection.js';
import { DATA_UUID, STATUS_UUID } from './uuids.js';

// 가짜 Web Bluetooth: 실제 기기 없이 연결·끊김·재연결 흐름만 확인합니다.
function fakeInsole({ failReconnect = false, statusSide = 0 } = {}) {
  const listeners = {};
  const chars = {};
  const makeChar = (uuid, value) => {
    const handlers = new Set();
    return (chars[uuid] = {
      value,
      addEventListener: (_, fn) => handlers.add(fn),
      startNotifications: async () => {},
      readValue: async () => value,
      emit(dv) {
        for (const fn of handlers) fn({ target: { value: dv } });
      },
      count: () => handlers.size,
    });
  };
  const status = new DataView(
    Uint8Array.from([0x5a, 0, 0x32, statusSide, 0x02, 1]).buffer,
  );
  makeChar(DATA_UUID);
  makeChar(STATUS_UUID, status);
  let connects = 0;
  const device = {
    name: 'INSOLE-L',
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: () => {},
    gatt: {
      connect: async () => {
        connects++;
        if (failReconnect && connects > 1) throw new Error('fail');
        return {
          getPrimaryService: async () => ({
            getCharacteristic: async (u) => chars[u],
          }),
        };
      },
      disconnect: () => {},
    },
  };
  return {
    device,
    chars,
    drop: () => listeners.gattserverdisconnected(),
    connects: () => connects,
  };
}

const packet = (seq) =>
  new DataView(
    Uint8Array.from([0x02, seq & 0xff, seq >> 8, ...new Array(36).fill(0)])
      .buffer,
  );
const make = (insole, extra = {}) =>
  createConnection({
    getBluetooth: () => ({ requestDevice: async () => insole.device }),
    isSecure: () => true,
    reconnectTimeoutMs: 50,
    ...extra,
  });

test('블루투스를 지원하지 않거나 HTTPS가 아니면 안내 문구', async () => {
  const none = createConnection({ getBluetooth: () => undefined });
  assert.equal(none.getSupport().reason, 'unsupported');
  assert.equal(await none.connectFoot('left'), false);
  assert.match(none.getSnapshot().left.error, /안드로이드 크롬/);
  const http = createConnection({
    getBluetooth: () => ({}),
    isSecure: () => false,
  });
  assert.equal(http.getSupport().reason, 'insecure');
});

test('연결 → 패킷 수신 → 상태·유실 반영', async () => {
  const insole = fakeInsole();
  const ble = make(insole);
  const got = [];
  ble.onSamples((side, samples) => got.push([side, samples.length]));
  assert.equal(await ble.connectFoot('left'), true);
  assert.equal(ble.getSnapshot().left.status, 'connected');
  assert.equal(ble.getSnapshot().left.info.batteryPercent, 90);
  assert.equal(ble.getSnapshot().right.status, 'idle'); // 한 번에 한 발만
  insole.chars[DATA_UUID].emit(packet(1));
  insole.chars[DATA_UUID].emit(packet(4));
  assert.deepEqual(got, [
    ['left', 2],
    ['left', 2],
  ]);
  assert.equal(ble.getSnapshot().left.lostSamples, 4);
  assert.equal(ble.getSnapshot().left.lastPacketHex.startsWith('02 04 00'), true);
});

test('기기 상태의 실제 좌우가 선택한 발과 다르면 연결하지 않는다', async () => {
  const ble = make(fakeInsole({ statusSide: 1 }));
  assert.equal(await ble.connectFoot('left'), false);
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
});

test('끊기면 재연결을 딱 한 번 시도하고, 성공하면 다시 연결됨(중복 수신 없음)', async () => {
  const insole = fakeInsole();
  const ble = make(insole);
  await ble.connectFoot('left');
  const states = [];
  ble.subscribe(() => states.push(ble.getSnapshot().left.status));
  insole.drop();
  assert.equal(ble.getSnapshot().left.status, 'reconnecting');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ble.getSnapshot().left.status, 'connected');
  assert.equal(insole.connects(), 2);
  assert.equal(insole.chars[DATA_UUID].count(), 1);
  assert.ok(states.includes('reconnecting'));
});

test('재연결에 실패하면 끊김으로 두고 더 시도하지 않음', async () => {
  const insole = fakeInsole({ failReconnect: true });
  const ble = make(insole);
  await ble.connectFoot('left');
  insole.drop();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
  assert.equal(insole.connects(), 2); // 첫 연결 + 재연결 한 번
  assert.match(ble.getSnapshot().left.error, /다시 연결/);
});

test('기기 선택 창을 닫으면(NotFoundError) 처음 상태로 돌아감', async () => {
  const ble = createConnection({
    getBluetooth: () => ({
      requestDevice: async () => {
        throw Object.assign(new Error('cancel'), { name: 'NotFoundError' });
      },
    }),
    isSecure: () => true,
  });
  assert.equal(await ble.connectFoot('right'), false);
  assert.equal(ble.getSnapshot().right.status, 'idle');
  assert.equal(ble.getSnapshot().right.error, null);
});

test('사용자가 직접 끊으면 재연결하지 않음', async () => {
  const insole = fakeInsole();
  const ble = make(insole);
  await ble.connectFoot('left');
  ble.disconnectFoot('left');
  insole.drop();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
  assert.equal(insole.connects(), 1);
});
