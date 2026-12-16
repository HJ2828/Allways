// 자전거 여행 한 판의 진행 계산 (화면 없이 값만 다룸)
//
// run = {
//   stamped: ['STOP-1', ...],     받은 도장 (쉼터 id, 받은 순서)
//   stampDates: { 'STOP-1': '12.02' },
//   next: 2,                      지금 가는 곳 (game.stops의 번호). 도장을 다 받으면 마지막(도착)
//   pedals: 0,                    이번 구간에서 밟은 페달
//   todayPedals: 0,               오늘 밟은 페달 (결과 화면)
//   todayFrom: 1,                 오늘 출발한 곳 (결과 "달린 구간")
//   lastFoot: null,               마지막으로 디딘 발 'left' | 'right' (번갈아 밟아야 페달 1번)
//   lastStampId: null,            방금 받은 도장 (도착 도장 화면)
// }

// 이 화면들은 주소로 바로 들어오면 mocks의 예시 판을 씁니다
export const RIDE_STATES = [
  'ride',
  'ride-river',
  'ride-blossom',
  'paused',
  'ride-sea',
];

export const stampStops = (game) => game.stops.filter((stop) => stop.stampName);

// 아직 도장을 받지 않은 첫 쉼터의 번호. 다 받았으면 마지막(도착)
function nextStopIndex(game, stamped) {
  const index = game.stops.findIndex(
    (stop) => stop.stampName && !stamped.includes(stop.id),
  );
  return index === -1 ? game.stops.length - 1 : index;
}

export const isTripComplete = (game, run) =>
  stampStops(game).every((stop) => run.stamped.includes(stop.id));

// 지난번 쉬어 간 곳(checkpoint)부터 시작.
// 지난번에 바다까지 완주했으면 기록을 지우고 출발부터 (지도에서 이음이는 강변 쉼터까지)
export function createRun(game) {
  const done = stampStops(game).every((stop) =>
    game.checkpoint.stampedStopIds.includes(stop.id),
  );
  const { stampedStopIds, stampDates } = done
    ? { stampedStopIds: [], stampDates: {} }
    : game.checkpoint;
  const next = nextStopIndex(game, stampedStopIds);
  return {
    stamped: [...stampedStopIds],
    stampDates: { ...stampDates },
    next,
    pedals: 0,
    todayPedals: 0,
    todayFrom: Math.max(next - 1, 0),
    lastFoot: null,
    lastStampId: stampedStopIds.at(-1) ?? null,
  };
}

// 도장을 다 모은 뒤 "계속 달리기": 출발부터 새 여행 (오늘 밟은 페달은 그대로)
export function startNewTrip(run) {
  return {
    ...run,
    stamped: [],
    stampDates: {},
    next: 1,
    pedals: 0,
    todayFrom: 0,
    lastFoot: null,
    lastStampId: null,
  };
}

// 주소로 상태에 바로 들어왔을 때의 예시 판 (Figma 프레임 숫자)
export function sampleRun(game, state) {
  const sample = game.samples[state] ?? game.samples['ride-river'];
  const stampDates = Object.fromEntries(
    sample.stamped.map((id) => [
      id,
      game.checkpoint.stampDates[id] ?? game.today,
    ]),
  );
  return { ...sample, stampDates, lastStampId: sample.stamped.at(-1) ?? null };
}

// 번갈아 디딜 때만 페달 1번. 같은 발을 또 디디면 그대로
export function addPedal(run, side) {
  const expected = run.lastFoot === 'left' ? 'right' : 'left';
  if (side !== expected) return run;
  return {
    ...run,
    pedals: run.pedals + 1,
    todayPedals: run.todayPedals + 1,
    lastFoot: side,
  };
}

// 쉼터 도착: 도장을 받고 다음 쉼터로
export function arrive(game, run) {
  const stop = game.stops[run.next];
  const stamped = [...run.stamped, stop.id];
  return {
    ...run,
    stamped,
    stampDates: { ...run.stampDates, [stop.id]: game.today },
    next: nextStopIndex(game, stamped),
    pedals: 0,
    lastFoot: null,
    lastStampId: stop.id,
  };
}

// 지금 보이는 풍경: 가는 길의 풍경, enterAt번째 페달부터는 바뀐 풍경
export function sceneryOf(stop, pedals) {
  if (stop.enterScenery && pedals >= stop.enterAt) return stop.enterScenery;
  return stop.scenery;
}

// 쉼터에 도착했을 때의 풍경 (도장 화면 배경)
export const arrivalSceneryOf = (stop) => stop.enterScenery ?? stop.scenery;
