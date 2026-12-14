// 낚시 한 판의 흐름 계산 (화면 없이 값만)
// game: getFishingGame()이 돌려준 값

// 바다 화면(SeaGame) 하나가 그리는 단계
export const SEA_PHASES = Object.freeze([
  'today-sea',
  'cast',
  'waiting',
  'bite',
  'reel',
]);

// 잡은 물고기 등급 → 획득 화면 state 이름
export const CATCH_STATE_BY_RARITY = Object.freeze({
  common: 'catch-common',
  uncommon: 'catch-uncommon',
  rare: 'catch-rare',
  legendary: 'catch-legend',
});

export const CATCH_STATES = Object.freeze(Object.values(CATCH_STATE_BY_RARITY));

// 등급 이름 (배지·도감 설명)
export const RARITY_LABEL = Object.freeze({
  common: '일반',
  uncommon: '드묾',
  rare: '희귀',
  legendary: '전설',
});

export function findFish(game, fishId) {
  return game.fish.find((item) => item.id === fishId);
}

// 처음 상태: 시작 도감, 잡은 물고기 없음
export function createRun(game) {
  return { foundFishIds: [...game.foundFishIds], catches: [] };
}

// 이번에 던지면 걸릴 물고기 (잡히는 순서를 돌아가며)
export function nextFish(game, run) {
  const order = game.catchOrder;
  return findFish(game, order[run.catches.length % order.length]);
}

// 한 마리 잡기 → 새 run과 방금 잡은 기록을 돌려줌
// 기록: { fishId, isNew, dexCount } (dexCount: 잡은 뒤 도감에 등록된 수)
export function catchFish(game, run) {
  const fish = nextFish(game, run);
  const isNew = !run.foundFishIds.includes(fish.id);
  const foundFishIds = isNew
    ? [...run.foundFishIds, fish.id]
    : run.foundFishIds;
  const record = { fishId: fish.id, isNew, dexCount: foundFishIds.length };
  return {
    run: { ...run, foundFishIds, catches: [...run.catches, record] },
    record,
  };
}

// 주소로 바로 들어왔을 때 보여 줄 예시 판: 처음부터 count마리를 잡은 상태
export function sampleRun(game, count) {
  let run = createRun(game);
  for (let i = 0; i < count; i += 1) run = catchFish(game, run).run;
  return run;
}

// 주소로 바로 획득 화면에 들어왔을 때 보여 줄 기록 (Figma 프레임 값 그대로, mocks의 sampleCatches)
export function sampleCatch(game, rarity) {
  return game.sampleCatches[rarity];
}
