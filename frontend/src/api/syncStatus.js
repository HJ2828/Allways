import { getSync, uploadParticipant } from '../ble/start.js';

// /dev/ble 에서 보여 주는 걸음 판정·서버 전송 현황. 서버 모드가 아니면 걸음 수만 셉니다.
const EMPTY = Object.freeze({
  date: null,
  steps: {
    left: { total: 0, valid: 0 },
    right: { total: 0, valid: 0 },
  },
  sent: 0,
  duplicates: 0,
  rejected: 0,
  lastUploadAt: null,
  lastError: null,
  pending: 0,
});

/** @returns {typeof EMPTY} */
export const getSyncStatus = () => getSync()?.getSnapshot() ?? EMPTY;

export const subscribeSyncStatus = (listener) =>
  getSync()?.subscribe(listener) ?? (() => {});

/** 업로드 대기열을 비우고 지운 묶음 수를 돌려줍니다. */
export const clearSyncQueue = async () => (await getSync()?.clearQueue()) ?? 0;

/** 로그인한 시연자이고 서버 모드라서 걸음을 서버로 보낼 수 있는지 */
export const canUploadSteps = () => Boolean(uploadParticipant());
