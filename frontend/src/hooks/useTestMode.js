import { useSyncExternalStore } from 'react';
import { testMode } from '../ble/testMode.js';

// 시험 모드(서버에 올리지 않음) 켜짐 여부
export function useTestMode() {
  return useSyncExternalStore(testMode.subscribe, testMode.isOn, testMode.isOn);
}
