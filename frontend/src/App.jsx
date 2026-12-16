import { useEffect, useSyncExternalStore } from 'react';
import { RouterProvider } from 'react-router';
import { getParticipantContext, subscribeParticipant } from './api/session.js';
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
      onSignIn={protectedDevRoute ? undefined : openOnboarding}
      requiresAuth={protectedDevRoute}
    >
      <RouterProvider router={router} />
    </SessionGate>
  );
}

export default App;
