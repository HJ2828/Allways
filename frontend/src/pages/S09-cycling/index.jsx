import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getCyclingGame, saveCyclingCheckpoint } from '../../api/cycling.js';
import { ROUTES } from '../../app/routes.js';
import BottomSheet from '../../components/BottomSheet.jsx';
import Button from '../../components/Button.jsx';
import {
  clearGameResumePath,
  setGameResumePath,
} from '../../hooks/gameResume.js';
import { useScreenState } from '../../hooks/useScreenState.js';
import Passport from './Passport.jsx';
import RideGame from './RideGame.jsx';
import TravelMap from './TravelMap.jsx';
import {
  clearCyclingProgress,
  isInProgress,
  loadCyclingProgress,
  saveCyclingProgress,
} from './cyclingProgress.js';
import {
  arrive,
  createRun,
  isTripComplete,
  RIDE_STATES,
  sampleRun,
  stampStops,
  startNewTrip,
} from './cyclingRun.js';
import styles from './index.module.css';

// 주소로 바로 들어오면 예시 판(Figma 숫자)을 보여 주는 상태
const SAMPLE_STATES = [
  'ride-river',
  'ride-blossom',
  'paused',
  'stamp',
  'ride-sea',
  'result',
];
// 예시 판 중 처음부터 달리는 중으로 보여 줄 상태
const MOVING_SAMPLES = ['ride-river', 'ride-blossom', 'ride-sea'];

const shortName = (stop) => stop.stampName ?? stop.name;

// S-09C 국토종주 자전거. 상태는 주소의 ?state= 값으로 바꿉니다. (README.md 표)
// 모든 상태에서 하단 탭(게임 선택됨)이 보입니다. (app/routes.js의 ROUTES_WITH_BOTTOM_NAV)
// 게임 데이터는 처음 한 번 불러오고, 한 판의 진행(도장·페달)은 이 화면이 들고 있습니다.
// 달리기·쉼터 도착 중에 하단 탭으로 나갔다 오면 "다시 할까요?" 시트를 띄웁니다.
//   확인 → 떠났던 곳부터 이어서 / 그만하기 → 여행 지도(처음)부터
// "여기서 쉬기"를 누르면 받은 도장을 저장(api/cycling.js)하고, 다음에 들어오면 거기서부터 이어서 달립니다.
function CyclingPage() {
  const state = useScreenState();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [game, setGame] = useState(null);
  const [run, setRun] = useState(null);
  // 이어 할 수 있는 저장된 판. 주소에 ?state=가 있으면(상태를 직접 볼 때) 묻지 않습니다.
  const [resumeOffer, setResumeOffer] = useState(() =>
    searchParams.has('state') ? null : loadCyclingProgress(),
  );
  const [resumeSheetDismissed, setResumeSheetDismissed] = useState(false);
  // 처음 들어온 상태 (예시 판을 달리는 중으로 보여 줄지 정할 때)
  const [entryState] = useState(state);

  const goTo = (next) => {
    // 하단 탭이 새 주소로 다시 그려지기 전에 "게임" 탭이 갈 곳을 먼저 맞춤
    if (isInProgress(next)) setGameResumePath(ROUTES.GAME_CYCLING);
    else clearGameResumePath();
    setSearchParams({ state: next }, { replace: true });
  };

  // "확인"으로 저장된 화면에 도착하면 시트를 닫음
  if (resumeOffer && isInProgress(state)) setResumeOffer(null);

  useEffect(() => {
    let active = true;
    getCyclingGame()
      .then((data) => {
        if (!active) return;
        setGame(data);
        setRun(
          SAMPLE_STATES.includes(entryState)
            ? sampleRun(data, entryState)
            : createRun(data),
        );
      })
      .catch((error) => {
        // 가짜 데이터라 실패하지 않습니다. 서버를 붙일 때 실패 안내 문구를 정합니다. [확인 필요]
        console.error('[S-09C] 자전거 데이터를 불러오지 못했습니다.', error);
      });
    return () => {
      active = false;
    };
  }, [entryState]);

  // 달리기·쉼터 도착 중이면 저장하고 게임 탭이 이 화면으로 오게, 아니면 지움.
  // "다시 할까요?"에 답하기 전에는 저장된 판을 건드리지 않습니다.
  useEffect(() => {
    if (resumeOffer || !run) return;
    if (isInProgress(state)) {
      saveCyclingProgress({ state, run });
      setGameResumePath(ROUTES.GAME_CYCLING);
    } else {
      clearCyclingProgress();
      clearGameResumePath();
    }
  }, [state, run, resumeOffer]);

  if (!game || !run) return null;

  const complete = isTripComplete(game, run);

  const resume = () => {
    setRun(resumeOffer.run);
    goTo(resumeOffer.state);
  };

  const restart = () => {
    clearCyclingProgress();
    clearGameResumePath();
    setRun(createRun(game));
    setResumeOffer(null);
    goTo('map');
  };

  // 지도·결과의 "출발"·"계속 달리기": 도장을 다 모았으면 출발부터 새 여행
  const rideOn = () => {
    if (complete) setRun(startNewTrip(run));
    goTo('ride');
  };

  const rest = () => {
    const checkpoint = {
      stampedStopIds: run.stamped,
      stampDates: run.stampDates,
    };
    // 이번 방문 동안에도 "그만하기"·"다시 할까요? → 그만하기"가 이 쉬어 간 곳부터 시작하게
    setGame((current) => ({ ...current, checkpoint }));
    saveCyclingCheckpoint(checkpoint).catch((error) => {
      // 가짜 저장이라 실패하지 않습니다. 서버를 붙일 때 실패 안내 문구를 정합니다. [확인 필요]
      console.error('[S-09C] 쉬어 간 곳을 저장하지 못했습니다.', error);
    });
    goTo('result');
  };

  // 달리기 왼쪽 위 "그만하기": 하던 판을 지우고 게임 고르기(/game)로 나갑니다.
  // 다음에 들어오면 마지막으로 "여기서 쉬기"한 곳부터 시작합니다 (쉬지 않고 받은 도장은 남지 않음)
  const stop = () => {
    clearCyclingProgress();
    clearGameResumePath();
    navigate(ROUTES.GAME);
  };

  return (
    <>
      {renderScreen()}
      <BottomSheet
        open={Boolean(resumeOffer) && !resumeSheetDismissed && !isInProgress(state)}
        onDragClose={() => setResumeSheetDismissed(true)}
        title="다시 할까요?"
      >
        <div className={styles.actions}>
          <Button variant="secondary" onClick={restart}>
            그만하기
          </Button>
          <Button onClick={resume}>확인</Button>
        </div>
      </BottomSheet>
    </>
  );

  function renderScreen() {
    const riding = RIDE_STATES.includes(state);
    // 달리기·쉼터 도착은 RideGame 하나가 계속 그려서 배경이 끊기지 않습니다.
    // (도장을 다 모은 뒤에는 갈 쉼터가 없어 지도를 보여 줌)
    if ((riding && !complete) || state === 'stamp') {
      return (
        <RideGame
          game={game}
          run={run}
          mode={riding ? 'ride' : 'stamp'}
          startMoving={MOVING_SAMPLES.includes(state)}
          startToast={state === 'ride-blossom'}
          onRunChange={setRun}
          onArrive={() => {
            const nextRun = arrive(game, run);
            const checkpoint = {
              stampedStopIds: nextRun.stamped,
              stampDates: nextRun.stampDates,
            };
            setRun(nextRun);
            setGame((current) => ({ ...current, checkpoint }));
            saveCyclingCheckpoint(checkpoint).catch((error) => {
              console.error('[S-09C] 도장을 저장하지 못했습니다.', error);
            });
            goTo('stamp');
          }}
          onRest={rest}
          onContinue={() => goTo('ride')}
          onStop={stop}
        />
      );
    }

    if (state === 'result') {
      const lastStamp = game.stops.find((item) => item.id === run.lastStampId);
      const from = game.stops[run.todayFrom];
      return (
        <Passport
          stampStops={stampStops(game)}
          stamped={run.stamped}
          nextStopId={complete ? null : game.stops[run.next].id}
          todayPedals={run.todayPedals}
          route={
            lastStamp && lastStamp !== from
              ? `${shortName(from)} → ${shortName(lastStamp)}`
              : shortName(from)
          }
          morePedals={run.todayPedals - game.lastPedals}
          onContinue={rideOn}
          onMap={() => {
            // 바다까지 완주했으면 기록을 지우고 처음 지도로 (이음이는 강변 쉼터까지)
            if (complete) setRun(startNewTrip(run));
            goTo('map');
          }}
        />
      );
    }

    // 'default'·'map'과 모르는 값은 여행 지도
    return (
      <TravelMap
        stops={game.stops}
        stamped={run.stamped}
        target={run.next}
        complete={complete}
        onStart={rideOn}
      />
    );
  }
}

export default CyclingPage;
