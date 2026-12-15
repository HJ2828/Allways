import { deviceStatus } from '../mocks/common.js';
import { deviceOverview, insolePairing } from '../mocks/device.js';
import { respond } from './respond.js';
import { ble, isLiveDevice, liveBuffer, sensorHealth } from '../ble/index.js';
import {
  liveConnection,
  liveFootContact,
  liveInsolePairing,
  liveOverview,
} from '../ble/liveDevice.js';

// 실제 인솔이 한쪽이라도 연결돼 있으면 실제 값을, 아니면 가짜 데이터를 돌려줍니다 (기본은 가짜).
const recentBySide = () => ({
  left: liveBuffer.recent('left'),
  right: liveBuffer.recent('right'),
});

/**
 * 인솔 기기 상태 (켜진 발, 지금 발이 닿아 있는지)
 * @returns {Promise<import('./types.js').DeviceStatus>}
 */
export function getDeviceStatus() {
  if (isLiveDevice()) {
    const recent = recentBySide();
    return respond({
      connection: liveConnection(ble.getSnapshot()),
      footContact: {
        left: liveFootContact(recent.left),
        right: liveFootContact(recent.right),
      },
    });
  }
  return respond(deviceStatus);
}

/**
 * 깔창 연결 화면 (S-01c-1 연결 전): 발마다 연결 상태
 * @returns {Promise<import('./types.js').InsolePairing>}
 */
export function getInsolePairing() {
  if (isLiveDevice()) return respond(liveInsolePairing(ble.getSnapshot()));
  return respond(insolePairing);
}

/**
 * S-01 기기 화면의 시연 데이터
 * @param {string} state 화면 상태
 * @returns {Promise<import('./types.js').DeviceOverview>}
 */
export function getDeviceOverview(state = 'default') {
  // 특정 Figma 프레임(state)을 연 경우는 시연 데이터를 그대로 보여 줍니다.
  if (state === 'default' && isLiveDevice()) {
    const live = liveOverview(ble.getSnapshot(), recentBySide(), Date.now(), {
      left: sensorHealth.left.broken(),
      right: sensorHealth.right.broken(),
    });
    if (live) return respond(live);
  }
  return respond(deviceOverview[state] ?? deviceOverview.default);
}
