import { useSyncExternalStore } from 'react';
import { deviceConnection } from '../ble/connectionCheck.js';

export function useBleDevice() {
  return useSyncExternalStore(deviceConnection.subscribe, deviceConnection.getState);
}
