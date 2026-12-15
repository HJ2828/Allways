import { createConnection } from './connection.js';
import { createLiveBuffer } from './liveBuffer.js';
import { observeGMax } from './pressure.js';

// 앱 전체가 함께 쓰는 연결·메모리 버퍼 하나.
export const ble = createConnection();
export const liveBuffer = createLiveBuffer();
ble.onSamples((side, samples) => {
  liveBuffer.push(side, samples);
  observeGMax(samples);
});

// 지금 실제 기기를 쓰는 중인가: 한쪽이라도 연결됐거나 재연결 중일 때.
export function isLiveDevice() {
  const { left, right } = ble.getSnapshot();
  return [left, right].some(
    (f) => f.status === 'connected' || f.status === 'reconnecting',
  );
}
