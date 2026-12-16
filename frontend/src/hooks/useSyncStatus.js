import { useSyncExternalStore } from 'react';
import { getSyncStatus, subscribeSyncStatus } from '../api/syncStatus.js';

// 오늘 판정한 걸음 수, 보낸·대기 중인 배치 수, 마지막 업로드 시각
export function useSyncStatus() {
  return useSyncExternalStore(
    subscribeSyncStatus,
    getSyncStatus,
    getSyncStatus,
  );
}
