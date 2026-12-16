import { useEffect, useSyncExternalStore } from 'react';
import { RouterProvider } from 'react-router';
import { getParticipantContext, subscribeParticipant } from './api/session.js';
import { liveApiEnabled } from './api/transport.js';
import { router } from './app/router.jsx';
import { ROUTES } from './app/routes.js';
import { isVisitorLocation } from './app/visitorRoutes.js';
import SessionGate from './components/SessionGate.jsx';
import VisitorConsent from './components/VisitorConsent.jsx';

const getLocation = () => router.state.location;
const startVisitor = () => router.navigate(ROUTES.VISITOR);
const returnToVisitor = () =>
  router.navigate(ROUTES.VISITOR, { replace: true });
const openConsent = () =>
  router.navigate({ pathname: ROUTES.VISITOR, search: '?state=consent' });
const openWalk = () => router.navigate(ROUTES.WALK, { replace: true });
const openOnboarding = () =>
  router.navigate(ROUTES.ONBOARDING, { replace: true });

function App() {
  const participant = useSyncExternalStore(
    subscribeParticipant,
    getParticipantContext,
  );
  const location = useSyncExternalStore(router.subscribe, getLocation);
  const visitor = participant?.participantType === 'visitor';
  const protectedDevRoute = [ROUTES.DEV_BLE, ROUTES.DEV_BLE_FRONT_CHECK].includes(
    location.pathname,
  );
  // 로컬(mock) 모드에서는 개발 BLE 확인 화면을 바로 열고,
  // 실제 API를 연결한 경우에만 시연자 로그인을 요구합니다.
  const requiresDevAuth = protectedDevRoute && liveApiEnabled;
  const devAuthSubtitle =
    location.pathname === ROUTES.DEV_BLE
      ? 'back bluetooth 확인'
      : 'front bluetooth 확인';
  const restricted = visitor && !isVisitorLocation(location);

  useEffect(() => {
    if (restricted) openWalk();
  }, [restricted, location.key]);

  if (restricted) return null;
  if (location.pathname === ROUTES.VISITOR && (!participant || visitor)) {
    return (
      <VisitorConsent
        consentOpen={
          new URLSearchParams(location.search).get('state') === 'consent'
        }
        displayId={visitor ? participant.displayId : null}
        onConsent={openConsent}
        onBack={returnToVisitor}
        onHome={openWalk}
      />
    );
  }

  return (
    <SessionGate
      onVisitorStart={startVisitor}
      onSignIn={requiresDevAuth ? undefined : openOnboarding}
      requiresAuth={requiresDevAuth}
      authSubtitle={requiresDevAuth ? devAuthSubtitle : undefined}
    >
      <RouterProvider router={router} />
    </SessionGate>
  );
}

export default App;
