// 하던 낚시 저장 (하단 탭으로 다른 화면에 갔다가 돌아왔을 때 이어 하기)
// 브라우저 세션에만 저장합니다(sessionStorage). 탭을 닫으면 사라집니다.
// 저장 값: { state, run, lastRecord } — 떠날 때의 단계, 한 판의 진행, 방금 잡은 기록
import { CATCH_STATES } from './fishingRun.js';

const KEY = 'allways:fishing-progress';

// 이어 할 만한 단계: 던지기 ~ 획득. 오늘의 바다·결과·도감은 이어 할 것이 없음
const IN_PROGRESS_STATES = [
  'cast',
  'waiting',
  'bite',
  'reel',
  'lost',
  ...CATCH_STATES,
];

export function isInProgress(state) {
  return IN_PROGRESS_STATES.includes(state);
}

export function loadFishingProgress() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    return saved && isInProgress(saved.state) && saved.run ? saved : null;
  } catch {
    return null;
  }
}

export function saveFishingProgress(progress) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // 저장할 수 없으면(사생활 보호 모드 등) 이어 하기 없이 처음부터 합니다.
  }
}

export function clearFishingProgress() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 위와 같음
  }
}
