import { RECONNECT_TIMEOUT_MS } from './config.js';
import { createPacketDecoder } from './decoder.js';
import { parseStatus } from './status.js';
import { DATA_UUID, DEVICE_NAME, DEVICE_NAMES, SERVICE_UUID, STATUS_UUID } from './uuids.js';

// 발 한쪽의 연결 상태. 화면에는 이 값을 그대로 보여 줍니다.
//   idle 아직 연결 안 함 / connecting 연결 중 / connected 연결됨 / reconnecting 재연결 중 / disconnected 끊김
// [확인 필요] 안내 문구는 Figma에 없어서 임시로 썼습니다.
export const SUPPORT_MESSAGE = {
  unsupported:
    '이 브라우저에서는 인솔을 연결할 수 없어요. 안드로이드 크롬으로 열어 주세요.',
  insecure: '보안 연결(HTTPS) 주소에서만 인솔을 연결할 수 있어요.',
};

const emptyFoot = () => ({
  status: 'idle',
  deviceName: null,
  info: null, // 기기 상태 6바이트 해석 결과
  lostSamples: 0,
  packets: 0,
  lastPacketAt: null,
  lastPacketHex: null,
  error: null,
});

// Web Bluetooth 연결 관리. bluetooth를 바꿔 끼울 수 있게 만들어 두었습니다(시험용).
export function createConnection({
  getBluetooth = () => globalThis.navigator?.bluetooth,
  isSecure = () => globalThis.isSecureContext !== false,
  reconnectTimeoutMs = RECONNECT_TIMEOUT_MS,
} = {}) {
  let snapshot = { left: emptyFoot(), right: emptyFoot() };
  const listeners = new Set();
  const sampleListeners = new Set();
  const links = { left: null, right: null }; // 발마다 { device, decoder, token, manual }

  function setFoot(side, patch) {
    snapshot = { ...snapshot, [side]: { ...snapshot[side], ...patch } };
    for (const listener of listeners) listener();
  }

  function getSupport() {
    if (!getBluetooth())
      return {
        ok: false,
        reason: 'unsupported',
        message: SUPPORT_MESSAGE.unsupported,
      };
    if (!isSecure())
      return {
        ok: false,
        reason: 'insecure',
        message: SUPPORT_MESSAGE.insecure,
      };
    return { ok: true, reason: null, message: null };
  }

  function handleData(side, link, event) {
    if (links[side] !== link) return;
    try {
      const { samples, lost } = link.decoder(event.target.value);
      const foot = snapshot[side];
      setFoot(side, {
        packets: foot.packets + 1,
        lostSamples: foot.lostSamples + lost,
        lastPacketAt: Date.now(),
        lastPacketHex: Array.from(new Uint8Array(
          event.target.value.buffer,
          event.target.value.byteOffset,
          event.target.value.byteLength,
        )).map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(' '),
      });
      if (samples.length)
        for (const fn of sampleListeners) fn(side, samples, lost);
    } catch {
      // 깨진 패킷 하나가 전체 수신을 멈추게 하지 않습니다.
    }
  }

  function handleStatus(side, link, event) {
    if (links[side] !== link) return;
    const info = parseStatus(event.target.value);
    if (info) setFoot(side, { info });
  }

  // GATT 연결 + 특성 구독. 연결·재연결에서 함께 씁니다.
  async function openGatt(side, link) {
    const server = await link.device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    const data = await service.getCharacteristic(DATA_UUID);
    const status = await service.getCharacteristic(STATUS_UUID);
    if (links[side] !== link || link.token.cancelled)
      throw new Error('cancelled');
    link.decoder = createPacketDecoder(side); // 연결마다 순번·시간 기준을 새로 잡습니다.
    // 같은 함수를 다시 달면 중복 등록되지 않으므로, 재연결 때 데이터가 두 번 들어오지 않습니다.
    link.onData ??= (e) => handleData(side, link, e);
    link.onStatus ??= (e) => handleStatus(side, link, e);
    data.addEventListener('characteristicvaluechanged', link.onData);
    status.addEventListener('characteristicvaluechanged', link.onStatus);
    await data.startNotifications();
    let first = null;
    try {
      first = parseStatus(await status.readValue());
    } catch {
      // 상태 읽기는 실패해도 걸음 데이터 수신에는 영향이 없습니다.
    }
    if (first?.side && first.side !== side)
      throw new Error('선택한 인솔의 좌우 정보가 다릅니다.');
    if (first) setFoot(side, { info: first });
    await status.startNotifications();
  }

  async function reconnectOnce(side, link) {
    setFoot(side, { status: 'reconnecting', error: null });
    const token = { cancelled: false };
    link.token = token;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('timeout')),
        reconnectTimeoutMs,
      );
    });
    try {
      await Promise.race([openGatt(side, link), timeout]);
      if (links[side] !== link || link.manual) return false;
      if (link.device.gatt?.connected === false) throw new Error('disconnected');
      setFoot(side, { status: 'connected', error: null });
      return true;
    } catch {
      token.cancelled = true;
      const active = links[side] === link && !link.manual;
      if (active) link.manual = true; // 실패 뒤 disconnect 이벤트가 재시도를 반복하지 않게 합니다.
      try {
        link.device.gatt?.disconnect();
      } catch {
        // 이미 끊겨 있으면 그대로 둡니다.
      }
      if (active && links[side] === link && snapshot[side].status === 'reconnecting')
        setFoot(side, {
          status: 'disconnected',
          error: '연결이 끊겼어요. 다시 연결해 주세요.',
        });
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  function onDisconnected(side, link) {
    if (links[side] !== link || link.manual) return;
    if (snapshot[side].status === 'reconnecting') return;
    if (link.device.gatt?.connected) return; // 재연결 뒤 늦게 도착한 이전 끊김 이벤트
    // 자동 재연결은 끊길 때마다 딱 한 번. 실패하면 사용자가 버튼을 다시 눌러야 합니다.
    reconnectOnce(side, link);
  }

  // 재연결 화면 진입 시 기존 허가를 이용합니다. 최초 허가는 버튼의 requestDevice가 필요합니다.
  async function reconnectFoot(side, { force = false } = {}) {
    const support = getSupport();
    if (!support.ok) {
      setFoot(side, { error: support.message });
      return false;
    }
    if (!DEVICE_NAME[side]) return false;
    const current = snapshot[side].status;
    if (!force && current === 'connected' && links[side]?.device.gatt?.connected !== false)
      return true;
    if (current === 'connecting' || current === 'reconnecting') return false;
    setFoot(side, { status: 'reconnecting', error: null });

    let link = links[side];
    if (!link) {
      try {
        const granted = await getBluetooth().getDevices?.();
        if (snapshot[side].status !== 'reconnecting') return false;
        const candidates = granted?.filter((device) =>
          DEVICE_NAMES[side].includes(device.name));
        if (candidates?.length !== 1) {
          setFoot(side, { status: 'disconnected', error: null });
          return false;
        }
        const device = candidates[0];
        link = {
          device,
          decoder: null,
          token: { cancelled: false },
          manual: false,
          onDrop: null,
        };
        link.onDrop = () => onDisconnected(side, link);
        links[side] = link;
        device.addEventListener('gattserverdisconnected', link.onDrop);
        setFoot(side, { deviceName: device.name });
      } catch {
        if (snapshot[side].status === 'reconnecting')
          setFoot(side, { status: 'disconnected', error: null });
        return false;
      }
    }
    link.manual = false;
    if (force && current === 'connected') {
      try {
        link.device.gatt?.disconnect();
      } catch {
        // 이미 끊긴 기기도 같은 참조로 다시 연결을 시도합니다.
      }
    }
    return reconnectOnce(side, link);
  }

  // 사용자가 버튼을 눌렀을 때만 부릅니다 (requestDevice는 사용자 동작 안에서만 허용됨).
  async function connectFoot(side) {
    const support = getSupport();
    if (!support.ok) {
      setFoot(side, { error: support.message });
      return false;
    }
    if (!DEVICE_NAME[side]) return false;
    if (
      ['connecting', 'connected', 'reconnecting'].includes(
        snapshot[side].status,
      )
    )
      return true;
    const before = snapshot[side].status; // 기기 선택 창을 닫으면 이 상태로 돌아갑니다.
    setFoot(side, { status: 'connecting', error: null });
    let link = null;
    try {
      const device = await getBluetooth().requestDevice({
        filters: DEVICE_NAMES[side].map((name) => ({ name })),
        optionalServices: [SERVICE_UUID],
      });
      links[side]?.device.removeEventListener?.(
        'gattserverdisconnected',
        links[side].onDrop,
      );
      link = {
        device,
        decoder: null,
        token: { cancelled: false },
        manual: false,
        onDrop: null,
      };
      link.onDrop = () => onDisconnected(side, link);
      links[side] = link;
      device.addEventListener('gattserverdisconnected', link.onDrop);
      setFoot(side, { deviceName: device.name ?? DEVICE_NAME[side] });
      await openGatt(side, link);
      setFoot(side, { status: 'connected', error: null });
      return true;
    } catch (error) {
      if (link) {
        link.manual = true;
        try {
          link.device.gatt?.disconnect();
        } catch {
          // 이미 끊겨 있으면 그대로 둡니다.
        }
      }
      // 기기 선택 창을 닫은 경우(NotFoundError)는 조용히 처음 상태로 돌립니다.
      const cancelled = error?.name === 'NotFoundError';
      setFoot(side, {
        status: cancelled ? before : 'disconnected',
        error: cancelled
          ? null
          : '인솔에 연결하지 못했어요. 다시 시도해 주세요.',
      });
      return false;
    }
  }

  function disconnectFoot(side) {
    const link = links[side];
    if (link) {
      link.manual = true;
      link.token.cancelled = true;
      links[side] = null;
      link.device.removeEventListener?.('gattserverdisconnected', link.onDrop);
      try {
        link.device.gatt?.disconnect();
      } catch {
        // 이미 끊겨 있으면 그대로 둡니다.
      }
    }
    if (snapshot[side]) setFoot(side, { ...emptyFoot(), status: 'disconnected' });
  }

  return {
    getSupport,
    connectFoot,
    reconnectFoot,
    disconnectFoot,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onSamples(listener) {
      sampleListeners.add(listener);
      return () => sampleListeners.delete(listener);
    },
  };
}
