import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import ScreenPlaceholder from '../../app/ScreenPlaceholder.jsx';
import { ROUTES } from '../../app/routes.js';
import { useScreenState } from '../../hooks/useScreenState.js';
import DisconnectView from './DisconnectView.jsx';
import DoneView from './DoneView.jsx';
import LiftView from './LiftView.jsx';
import { PAUSE_STEPS } from './pauseSteps.js';
import PrepareView from './PrepareView.jsx';
import StandView from './StandView.jsx';
import StartView from './StartView.jsx';
import { useLeaveMyWalk } from './useLeaveMyWalk.js';
import WalkView from './WalkView.jsx';

// 시연용: 단계 화면(S-12-1~4)에서 D 키를 누르면 연결이 끊긴 것으로 보고 S-12-6을 띄웁니다.
// 실제 깔창 연결이 붙으면 이 자리에서 연결 상태를 받아 바꿉니다.
function useDisconnectKey(state) {
  const navigate = useNavigate();
  useEffect(() => {
    if (!PAUSE_STEPS[state]) return undefined;
    const onKeyDown = (event) => {
      if (event.repeat || event.code !== 'KeyD') return;
      navigate(`${ROUTES.MY_WALK}?state=disconnected&from=${state}`);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, navigate]);
}

// S-12 내 걸음 만들기. 상태는 ?state= 로 바꿉니다 (README 참고).
// 아직 만들지 않은 상태는 빈 페이지로 둡니다.
function MyWalkPage() {
  const state = useScreenState();
  const location = useLocation();
  const [checkingFromDevice] = useState(
    () => location.state?.myWalkMode === 'check',
  );
  const [searchParams] = useSearchParams();
  useDisconnectKey(state);
  const leave = useLeaveMyWalk(); // 그만두면 들어오기 직전 기기 화면으로

  if (state === 'default') {
    return (
      <StartView
        onLeave={leave}
        title={checkingFromDevice ? '내 걸음 확인하기' : '내 걸음 만들기'}
      />
    );
  }
  if (state === 'prepare') return <PrepareView />;
  // key: 왼발 → 오른발로 넘어갈 때 타이머를 새로 시작
  if (state === 'lift') return <LiftView key="left" side="left" />;
  if (state === 'lift-right') return <LiftView key="right" side="right" />;
  // 자세별 주소는 시연용 진입점입니다. 진입한 뒤에는 한 화면에서 자세를 바꿉니다.
  if (['tiptoe', 'heel', 'outer'].includes(state))
    return <StandView key={state} initialStand={state} />;
  if (state === 'walk') return <WalkView />;
  if (state === 'done') return <DoneView />;
  // S-12-6 연결 끊김: from = 끊겼을 때 하던 단계 (예: ?state=disconnected&from=lift)
  if (state === 'disconnected') {
    const from = searchParams.get('from') ?? 'lift';
    return <DisconnectView key={from} from={from} />;
  }
  return <ScreenPlaceholder screenId="S-12" screenName="내 걸음 만들기" />;
}

export default MyWalkPage;
