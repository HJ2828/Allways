import { getDashboardVersion } from '../api/dashboardConfig.js';
import { getParticipantContext } from '../api/session.js';
import { liveApiEnabled } from '../api/transport.js';
import { ble } from './index.js';
import { createRecorder } from './recorder.js';
import * as store from './store.js';

// 서버 모드에서 로그인한 시연자의 가명(예: P01). 로그인 전이거나 가짜 데이터 모드면 'LOCAL'.
export function currentParticipant() {
  return (liveApiEnabled && getParticipantContext()?.pseudonym) || 'LOCAL';
}

let version = 'unknown';
const recorder = createRecorder({
  store,
  getMeta: () => ({
    participant: currentParticipant(),
    dashboardVersion: version,
    source: 'measured',
  }),
});

let started = false;
// 앱에서 한 번만 부릅니다. 발이 연결되면 받은 샘플을 날짜별 저장소에 쌓습니다.
export function startRecording() {
  if (started || typeof indexedDB === 'undefined') return;
  started = true;
  getDashboardVersion().then((v) => (version = v));
  store.deleteOld().catch(() => {});
  ble.onSamples((side, samples) => recorder.add(side, samples));
  // 탭을 숨기거나 닫기 전에 남은 샘플을 저장합니다.
  const save = () => recorder.flush();
  document.addEventListener(
    'visibilitychange',
    () => document.hidden && save(),
  );
  window.addEventListener('pagehide', save);
}

export const flushRecording = () => recorder.flush();
