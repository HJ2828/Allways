import { ONBOARDING_CONNECTION_STATE, ROUTES } from './routes.js';

const visitorPaths = new Set([
  '/',
  ROUTES.VISITOR,
  ROUTES.WALK,
  ROUTES.GAME,
  ROUTES.GAME_DRUM,
  ROUTES.GAME_FISHING,
  ROUTES.GAME_CYCLING,
  ROUTES.DEVICE,
]);

export function isVisitorLocation({ pathname, search }) {
  if (!visitorPaths.has(pathname)) return false;
  if (pathname === ROUTES.DEVICE) {
    return new URLSearchParams(search).get('state') !== ONBOARDING_CONNECTION_STATE;
  }
  if (pathname !== ROUTES.WALK) return true;
  // 일반 걸음 기록은 보이되 압력·착지·실험 기록이 있는 화면 상태는 열지 않습니다.
  const states = new URLSearchParams(search).getAll('state');
  return states.every((state) => ['', 'default', 'no-record'].includes(state));
}
