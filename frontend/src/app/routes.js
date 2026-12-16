// 화면 경로 상수 (AGENTS.md F5)
// 다른 화면으로 이동할 때는 주소 문자열 대신 이 상수를 사용합니다.
export const ROUTES = Object.freeze({
  WALK: '/walk',
  ONBOARDING: '/onboarding',
  VISITOR: '/visitor',
  SUMMARY: '/walk/summary',
  MY_WALK: '/my-walk',
  CALIBRATION: '/calibration',
  CHANGE: '/change',
  GAME: '/game',
  GAME_DRUM: '/game/drum',
  GAME_FISHING: '/game/fishing',
  GAME_CYCLING: '/game/cycling',
  DEVICE: '/device',
  FAMILY: '/family',
  OUTING: '/outing',
  // 개발 확인용 (실제 화면 아님): 공통 컴포넌트 모음
  DEV_COMPONENTS: '/dev/components',
  // 개발·시연자 확인용: 인솔 연결과 날짜별 원시 CSV 내려받기
  DEV_BLE: '/dev/ble',
  DEV_BLE_FRONT_CHECK: '/dev/ble/frontcheck',
});

export const ONBOARDING_CONNECTION_STATE = 'onboarding-connect';

// ALLWays 화면의 공통 하단 탭. ThinQ 외출·귀가는 자체 하단 메뉴를 사용합니다.
export const ROUTES_WITH_BOTTOM_NAV = Object.freeze([
  ROUTES.WALK,
  ROUTES.SUMMARY,
  ROUTES.CHANGE,
  ROUTES.GAME,
  ROUTES.GAME_DRUM,
  ROUTES.GAME_FISHING,
  ROUTES.GAME_CYCLING,
  ROUTES.DEVICE,
  ROUTES.MY_WALK,
  ROUTES.FAMILY,
]);
