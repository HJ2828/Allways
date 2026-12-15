import { createConnection } from './connection.js';
import { createLiveBuffer } from './liveBuffer.js';
import { observeGMax } from './pressure.js';
import { createSensorHealth } from './sensorHealth.js';

// 앱 전체가 함께 쓰는 연결·메모리 버퍼 하나.
export const ble = createConnection();
export const liveBuffer = createLiveBuffer();
export const sensorHealth = {
  left: createSensorHealth('left'),
  right: createSensorHealth('right'),
};
ble.onSamples((side, samples) => {
  liveBuffer.push(side, samples);
  observeGMax(samples);
  sensorHealth[side].push(samples);
});
// 새로 연결된 발은 단선 판단을 처음부터 다시 합니다.
const wasLive = { left: false, right: false };
ble.subscribe(() => {
  const snap = ble.getSnapshot();
  for (const side of ['left', 'right']) {
    const live = ['connected', 'reconnecting'].includes(snap[side].status);
    if (live && !wasLive[side]) sensorHealth[side].reset();
    wasLive[side] = live;
  }
});

// 지금 실제 기기를 쓰는 중인가: 한쪽이라도 연결됐거나 재연결 중일 때.
export function isLiveDevice() {
  const { left, right } = ble.getSnapshot();
  return [left, right].some(
    (f) => f.status === 'connected' || f.status === 'reconnecting',
  );
}
