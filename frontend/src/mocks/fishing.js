// S-09-F 낚시 가짜 데이터 (담당: 양민주)
// 값은 Figma "3차 프로젝트" › 하이파이 UI › S-09-F 프레임에 적힌 그대로입니다. (AGENTS.md F9)
// 화면에서 직접 import하지 않고 api/fishing.js를 통해 읽습니다.

// 바다에 사는 물고기 8종 (도감 순서)
// rarity: 'common' 일반 | 'uncommon' 드묾 | 'rare' 희귀 | 'legendary' 전설
// stars: 희귀도 별 개수 / maxSize: 도감에 적힌 최고 크기 (S-09F-09b)
const fish = [
  {
    id: 'FISH-01',
    key: 'mackerel',
    name: '고등어',
    rarity: 'common',
    stars: 1,
    maxSize: '32cm',
  },
  {
    id: 'FISH-02',
    key: 'horse-mackerel',
    name: '전갱이',
    rarity: 'common',
    stars: 1,
    maxSize: '24cm',
  },
  {
    id: 'FISH-03',
    key: 'rockfish',
    name: '볼락',
    rarity: 'common',
    stars: 1,
    maxSize: '21cm',
  },
  {
    id: 'FISH-04',
    key: 'seabream',
    name: '참돔',
    rarity: 'uncommon',
    stars: 2,
    maxSize: '41cm',
  },
  {
    id: 'FISH-05',
    key: 'flatfish',
    name: '광어',
    rarity: 'uncommon',
    stars: 2,
    maxSize: '48cm',
  },
  {
    id: 'FISH-06',
    key: 'puffer',
    name: '복어',
    rarity: 'uncommon',
    stars: 2,
    maxSize: '18cm',
  },
  {
    id: 'FISH-07',
    key: 'octopus',
    name: '문어',
    rarity: 'rare',
    stars: 3,
    maxSize: '60cm',
  },
  {
    id: 'FISH-08',
    key: 'tuna',
    name: '황금 참치',
    rarity: 'legendary',
    stars: 4,
    maxSize: '1.2m',
  },
];

export const fishingMock = {
  fish,
  // 게임을 시작할 때 이미 찾은 물고기 (고등어, 전갱이, 참돔 = 도감 3 / 8, Figma S-09-F-01 그대로)
  foundFishIds: ['FISH-01', 'FISH-02', 'FISH-04'],
  // 던질 때마다 잡히는 물고기 순서. 끝까지 가면 처음부터 다시 돈다.
  // 1번째 고등어(또 만났어요 · 3 / 8) → 2번째 참돔(또 만났어요 · 3 / 8)
  // → 3번째 황금 참치(새로운 친구 · 4 / 8) → 4번째 문어(새로운 친구 · 5 / 8)
  // 세 마리를 잡으면 Figma 결과(S-09F-10)·도감(S-09F-09, 4 / 8)과 같아진다.
  catchOrder: ['FISH-01', 'FISH-04', 'FISH-08', 'FISH-07'],
  // 주소(?state=)로 획득 화면에 바로 들어왔을 때 보여 줄 예시. Figma 프레임 값 그대로.
  // dexCount: 잡은 뒤 도감 수 / isNew: "새로운 친구!"(true) · "또 만났어요"(false)
  // S-09F-07(참돔 새로운 친구 · 4 / 8)은 S-09-F-01(참돔 이미 공개)과 숫자가 맞지 않아
  // 실제로 한 판을 할 때는 나오지 않고, 이 예시로만 보인다. 희귀(문어)는 Figma 프레임이 없어 임의 값.
  sampleCatches: {
    common: { fishId: 'FISH-01', isNew: false, dexCount: 3 },
    uncommon: { fishId: 'FISH-04', isNew: true, dexCount: 4 },
    rare: { fishId: 'FISH-07', isNew: true, dexCount: 4 },
    legendary: { fishId: 'FISH-08', isNew: true, dexCount: 4 },
  },
  // 오른쪽 위 양동이 숫자 (Figma 값)
  bucketLabel: '999+',
  // 낚싯대를 던진 뒤 입질이 올 때까지 기다리는 시간(ms) [임의 결정]
  biteDelayMs: 3000,
  // 던지기와 입질에 필요한 누름 시간(ms) (Figma "2초")
  holdMs: 2000,
  // 끌어올리기에 필요한 누름 시간(ms) (사용자 QA)
  reelHoldMs: 4000,
};
