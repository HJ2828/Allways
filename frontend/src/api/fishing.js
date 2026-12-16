// S-09-F 낚시 데이터 함수
// 지금은 mocks/fishing.js를 돌려주고, 나중에 FastAPI 서버를 붙일 때 이 파일 안쪽만 바꿉니다. (AGENTS.md F9)
import { fishingMock } from '../mocks/fishing.js';

// 낚시 게임 한 판에 필요한 데이터
// 돌려주는 값:
// {
//   fish: [{ id, key, name, rarity, stars, maxSize }],  물고기 8종 (도감 순서)
//   foundFishIds: ['FISH-01', ...],                     시작할 때 이미 찾은 물고기
//   catchOrder: ['FISH-01', ...],                       던질 때마다 잡히는 순서
//   bucketLabel: '999+',                                양동이 숫자
//   biteDelayMs: 3000, holdMs: 2000, reelHoldMs: 4000,   입질 대기, 던지기·입질 누름, 끌어올리기 누름 시간
// }
export async function getFishingGame() {
  const game = structuredClone(fishingMock);
  game.foundFishIds = [];
  try {
    const saved = JSON.parse(localStorage.getItem('allways:fishing-collection'));
    if (Array.isArray(saved)) {
      const validIds = new Set(game.fish.map((fish) => fish.id));
      game.foundFishIds = [...new Set(saved.filter((id) => validIds.has(id)))];
    }
  } catch { /* 저장소 사용 불가 시 기본 도감으로 시작합니다. */ }
  return game;
}

export function saveFishingCollection(foundFishIds) {
  if (!Array.isArray(foundFishIds)) return;
  const validIds = new Set(fishingMock.fish.map((fish) => fish.id));
  try {
    localStorage.setItem('allways:fishing-collection', JSON.stringify([...new Set(foundFishIds.filter((id) => validIds.has(id)))]));
  } catch { /* 저장 실패 시에도 현재 게임은 진행합니다. */ }
}
