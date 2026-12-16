import { useSyncExternalStore } from 'react';
import { ble } from '../ble/index.js';

// 양발 연결 상태를 화면에서 구독합니다. { left, right } 각 { status, info, lostSamples, error, … }
export function useBle() {
  return useSyncExternalStore(ble.subscribe, ble.getSnapshot, ble.getSnapshot);
}
