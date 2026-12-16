import { isLiveDevice, liveBuffer } from '../ble/index.js';
import { livePressureDemo } from '../ble/liveDevice.js';
import { getGMax } from '../ble/pressure.js';
import { pressureDemo } from '../mocks/pressureDemo.js';
import { respond } from './respond.js';

/**
 * 실제 인솔이 연결돼 있고 직전 걸음이 있으면 그 걸음 한 주기를, 아니면 시연 데이터를 돌려줍니다.
 * @returns {Promise<import('./types.js').PressureDemo>}
 */
export function getPressureDemo() {
  if (isLiveDevice()) {
    const live = livePressureDemo(
      { left: liveBuffer.recent('left'), right: liveBuffer.recent('right') },
      getGMax(),
    );
    if (live) return respond(live);
  }
  return respond(pressureDemo);
}
