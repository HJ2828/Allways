import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from './connection.js';
import { DATA_UUID, STATUS_UUID } from './uuids.js';

// 가짜 Web Bluetooth: 실제 기기 없이 연결·끊김·재연결 흐름만 확인합니다.
function fakeInsole({ failReconnect = false, statusSide = 0, name = 'INSOLE-L', connectDelayMs = 0 } = {}) {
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
  let disconnects = 0;
  const device = {
    name,
    addEventListener: (type, fn) => (listeners[type] = fn),
    removeEventListener: () => {},
    gatt: {
      connected: false,
      connect: async () => {
        connects++;
        if (failReconnect && connects > 1) throw new Error('fail');
        device.gatt.connected = true;
        if (connectDelayMs) await new Promise((resolve) => setTimeout(resolve, connectDelayMs));
        return {
          getPrimaryService: async () => ({
            getCharacteristic: async (u) => chars[u],
          }),
        };
      },
      disconnect: () => { disconnects++; device.gatt.connected = false; },
    },
  };
  return {
    device,
    chars,
    drop: () => { device.gatt.connected = false; listeners.gattserverdisconnected(); },
    connects: () => connects,
    disconnects: () => disconnects,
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
  insole.drop();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(insole.connects(), 2); // 실패 처리 중 발생한 끊김 이벤트도 무시
});

test('이미 연결된 발은 유지하지만 연결 끊기로 초기화한 발은 자동 재접속하지 않는다', async () => {
  const left = fakeInsole();
  let chooserCalls = 0;
  const ble = make(left, {
    getBluetooth: () => ({
      requestDevice: async () => { chooserCalls++; return left.device; },
    }),
  });
  await ble.connectFoot('left');
  assert.equal(await ble.reconnectFoot('left'), true);
  assert.equal(left.connects(), 1);
  ble.disconnectFoot('left');
  assert.equal(await ble.reconnectFoot('left'), false);
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
  assert.equal(left.connects(), 1);
  assert.equal(chooserCalls, 1);
});

test('다시 연결은 현재 GATT를 끊고 연결 중을 거쳐 같은 기기에 새로 연결한다', async () => {
  const insole = fakeInsole();
  const ble = make(insole);
  await ble.connectFoot('left');
  const statuses = [];
  ble.subscribe(() => statuses.push(ble.getSnapshot().left.status));
  const pending = ble.reconnectFoot('left', { force: true });
  assert.equal(ble.getSnapshot().left.status, 'reconnecting');
  assert.equal(insole.disconnects(), 1);
  assert.equal(await pending, true);
  assert.equal(ble.getSnapshot().left.status, 'connected');
  assert.equal(insole.connects(), 2);
  assert.ok(statuses.indexOf('reconnecting') < statuses.lastIndexOf('connected'));
});

test('강제 재연결이 실패하면 연결하기가 필요한 끊김 상태로 바뀐다', async () => {
  const insole = fakeInsole({ failReconnect: true });
  const ble = make(insole);
  await ble.connectFoot('left');
  const pending = ble.reconnectFoot('left', { force: true });
  assert.equal(ble.getSnapshot().left.status, 'reconnecting');
  assert.equal(await pending, false);
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
});

test('연결 중 다시 끊기면 연결됨으로 잘못 표시하지 않는다', async () => {
  const insole = fakeInsole({ connectDelayMs: 50 });
  const ble = make(insole);
  await ble.connectFoot('left');
  const pending = ble.reconnectFoot('left', { force: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  insole.device.gatt.connected = false;
  assert.equal(await pending, false);
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
});

test('끊김 이벤트를 놓쳐 상태만 연결됨으로 남아도 실제 GATT 상태로 다시 연결한다', async () => {
  const insole = fakeInsole();
  const ble = make(insole);
  await ble.connectFoot('left');
  insole.device.gatt.connected = false;
  assert.equal(ble.getSnapshot().left.status, 'connected');
  assert.equal(await ble.reconnectFoot('left'), true);
  assert.equal(insole.connects(), 2);
});

test('새로 연 탭에서는 이전에 허가한 기기를 getDevices로 찾아 자동 연결한다', async () => {
  const left = fakeInsole();
  const right = fakeInsole({ statusSide: 1, name: 'INSOLE-R' });
  const ble = createConnection({
    getBluetooth: () => ({
      getDevices: async () => [left.device, right.device],
      requestDevice: async () => { throw new Error('기기 선택 창을 열면 안 됩니다'); },
    }),
    isSecure: () => true,
  });
  assert.equal(await ble.reconnectFoot('right'), true);
  assert.equal(ble.getSnapshot().right.status, 'connected');
  assert.equal(right.connects(), 1);
  assert.equal(left.connects(), 0);
});

test('허가된 기기가 없거나 동명 기기가 여러 개면 선택 대기 상태로 둔다', async () => {
  const none = createConnection({
    getBluetooth: () => ({ getDevices: async () => [] }), isSecure: () => true,
  });
  assert.equal(await none.reconnectFoot('left'), false);
  assert.equal(none.getSnapshot().left.status, 'disconnected');
  assert.equal(none.getSnapshot().left.error, null);
  const duplicate = createConnection({
    getBluetooth: () => ({ getDevices: async () => [fakeInsole().device, fakeInsole().device] }),
    isSecure: () => true,
  });
  assert.equal(await duplicate.reconnectFoot('left'), false);
  assert.equal(duplicate.getSnapshot().left.status, 'disconnected');
  assert.equal(duplicate.getSnapshot().left.error, null);
});

test('허가 기기를 조회하는 동안 연결 끊기를 누르면 늦게 도착한 기기를 연결하지 않는다', async () => {
  const insole = fakeInsole();
  let finishLookup;
  const ble = createConnection({
    getBluetooth: () => ({ getDevices: () => new Promise((resolve) => { finishLookup = resolve; }) }),
    isSecure: () => true,
  });
  const pending = ble.reconnectFoot('left');
  assert.equal(ble.getSnapshot().left.status, 'reconnecting');
  ble.disconnectFoot('left');
  finishLookup([insole.device]);
  assert.equal(await pending, false);
  assert.equal(insole.connects(), 0);
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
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
  assert.equal(ble.getSnapshot().left.deviceName, null);
  assert.equal(ble.getSnapshot().left.info, null);
  assert.equal(ble.getSnapshot().left.lastPacketAt, null);
  insole.drop();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ble.getSnapshot().left.status, 'disconnected');
  assert.equal(insole.connects(), 1);
});

test('연결을 끊은 뒤 연결 하기에서는 이전 기기 대신 선택한 새 기기에 연결한다', async () => {
  const first = fakeInsole();
  const replacement = fakeInsole();
  let selected = first.device;
  let chooserCalls = 0;
  const ble = createConnection({
    getBluetooth: () => ({
      getDevices: async () => [first.device],
      requestDevice: async () => { chooserCalls++; return selected; },
    }),
    isSecure: () => true,
  });
  assert.equal(await ble.connectFoot('left'), true);
  ble.disconnectFoot('left');
  selected = replacement.device;
  assert.equal(await ble.connectFoot('left'), true);
  assert.equal(first.connects(), 1);
  assert.equal(replacement.connects(), 1);
  assert.equal(chooserCalls, 2);
});
