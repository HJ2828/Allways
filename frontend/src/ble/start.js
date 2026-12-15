import { getDashboardVersion } from '../api/dashboardConfig.js';
import { getParticipantContext, participantRequest } from '../api/session.js';
import { liveApiEnabled } from '../api/transport.js';
import { ble } from './index.js';
import { startRecording } from './recording.js';
import { createSyncManager } from './sync.js';
import { testMode } from './testMode.js';
import { createIndexedDbQueue } from './syncQueue.js';

let manager = null;

// 로그인한 시연자(tester)이고 서버 모드일 때만 업로드할 수 있습니다.
// 방문자는 서버가 인솔 걸음을 받지 않고, 가짜 데이터 모드에서는 서버가 없습니다.
export function uploadParticipant() {
  const context = getParticipantContext();
  if (
    !liveApiEnabled ||
    context?.participantType !== 'tester' ||
    context.source === 'demo'
  )
    return null;
  return { pseudonym: context.pseudonym };
}

export function getSync() {
  if (!manager && typeof indexedDB !== 'undefined') {
    manager = createSyncManager({
      ble,
      queue: createIndexedDbQueue(),
      send: (body) => participantRequest('sync', { method: 'POST', body }),
      getParticipant: uploadParticipant,
      getDashboardVersion,
      isTestMode: testMode.isOn,
    });
  }
  return manager;
}

// 앱을 열 때 한 번: 원시 CSV 기록과 걸음 업로드를 함께 시작합니다.
export function startBle() {
  startRecording();
  getSync();
}
