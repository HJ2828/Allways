import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getFishingGame, saveFishingCollection } from '../../api/fishing.js';
import { ROUTES } from '../../app/routes.js';
import BottomSheet from '../../components/BottomSheet.jsx';
import Button from '../../components/Button.jsx';
import {
  clearGameResumePath,
  setGameResumePath,
} from '../../hooks/gameResume.js';
import { useScreenState } from '../../hooks/useScreenState.js';
import Catch from './Catch.jsx';
import Collection from './Collection.jsx';
import Result from './Result.jsx';
import SeaGame from './SeaGame.jsx';
import {
  CATCH_STATE_BY_RARITY,
  CATCH_STATES,
  catchFish,
  createRun,
  findFish,
  nextFish,
  SEA_PHASES,
  sampleCatch,
  sampleRun,
} from './fishingRun.js';
import {
  clearFishingProgress,
  isInProgress,
  loadFishingProgress,
  saveFishingProgress,
} from './fishingProgress.js';
import styles from './ResumeSheet.module.css';

// 주소로 바로 들어왔을 때 보여 줄 예시 판의 잡은 수 (Figma 결과 화면: 3마리)
const SAMPLE_CATCH_COUNT = 3;

// 바다 화면에서 한 단계를 마치면 갈 다음 단계 (끌어올리기 다음은 획득)
const NEXT_SEA_PHASE = {
  'today-sea': 'cast',
  cast: 'waiting',
  waiting: 'bite',
  bite: 'reel',
};

const RARITY_BY_CATCH_STATE = Object.fromEntries(
  Object.entries(CATCH_STATE_BY_RARITY).map(([rarity, state]) => [
    state,
    rarity,
  ]),
);

// S-09-F 낚시. 상태는 주소의 ?state= 값으로 바꿉니다. (README.md 표)
// 모든 상태에서 하단 탭(게임 선택됨)이 보입니다. (app/routes.js의 ROUTES_WITH_BOTTOM_NAV)
// 게임 데이터는 처음 한 번 불러오고, 한 판의 진행(찾은 물고기·잡은 기록)은 이 화면이 들고 있습니다.
// 주소로 중간 상태에 바로 들어오면 Figma와 같은 예시 판을 보여 줍니다.
// 하던 낚시가 있는데 처음 주소(/game/fishing)로 들어오면 "다시 할까요?" 시트를 띄웁니다.
//   확인 → 떠났던 단계부터 이어서 / 그만하기 → 오늘의 바다(처음)부터
function FishingPage() {
  const state = useScreenState();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [game, setGame] = useState(null);
  const [run, setRun] = useState(null);
  const [lastRecord, setLastRecord] = useState(null);
  // 도감을 연 화면 (도감의 뒤로 가기가 돌아갈 곳). 주소로 바로 들어오면 없음 → 오늘의 바다
  const [collectionFrom, setCollectionFrom] = useState(null);
  // 이어 할 수 있는 저장된 판. 주소에 ?state=가 있으면(상태를 직접 볼 때) 묻지 않습니다.
  const [resumeOffer, setResumeOffer] = useState(() =>
    searchParams.has('state') ? null : loadFishingProgress(),
  );
  const [resumeSheetDismissed, setResumeSheetDismissed] = useState(false);

  const goTo = (next) => {
    // 하단 탭이 새 주소로 다시 그려지기 전에 "게임" 탭이 갈 곳을 먼저 맞춤
    if (isInProgress(next)) setGameResumePath(ROUTES.GAME_FISHING);
    else clearGameResumePath();
    setSearchParams({ state: next }, { replace: true });
  };

  // "확인"으로 저장된 단계에 도착하면 시트를 닫음 (그리는 중에 바로 반영해, 저장이 잠깐 지워지는 틈이 없게)
  if (resumeOffer && isInProgress(state)) setResumeOffer(null);

  useEffect(() => {
    let active = true;
    getFishingGame()
      .then((data) => {
        if (!active) return;
        setGame(data);
        setRun(createRun(data));
      })
      .catch((error) => {
        // 가짜 데이터라 실패하지 않습니다. 서버를 붙일 때 실패 안내 문구를 정합니다. [확인 필요]
        console.error('[S-09-F] 낚시 데이터를 불러오지 못했습니다.', error);
      });
    return () => {
      active = false;
    };
  }, []);

  // 진행 중(던지기~획득)이면 저장하고 게임 탭이 이 화면으로 오게, 아니면 지움.
  // "다시 할까요?"에 답하기 전에는 저장된 판을 건드리지 않습니다.
  useEffect(() => {
    if (resumeOffer || !run) return;
    if (isInProgress(state)) {
      saveFishingProgress({ state, run, lastRecord });
      setGameResumePath(ROUTES.GAME_FISHING);
    } else {
      clearFishingProgress();
      clearGameResumePath();
    }
  }, [state, run, lastRecord, resumeOffer]);

  if (!game || !run) return null;

  const resume = () => {
    setRun(resumeOffer.run);
    setLastRecord(resumeOffer.lastRecord);
    goTo(resumeOffer.state);
  };

  const restart = () => {
    clearFishingProgress();
    clearGameResumePath();
    setRun(createRun(game));
    setLastRecord(null);
    setResumeOffer(null);
    goTo('today-sea');
  };

  const screen = renderScreen();
  return (
    <>
      {screen}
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
    const played = run.catches.length > 0 || run.missedCount > 0;

    const handleCaught = () => {
      const result = catchFish(game, run);
      saveFishingCollection(result.run.foundFishIds);
      setRun(result.run);
      setLastRecord(result.record);
      const fish = findFish(game, result.record.fishId);
      goTo(CATCH_STATE_BY_RARITY[fish.rarity]);
    };

    const playAgain = () => {
      // 찾은 물고기(도감)는 그대로 두고, 오늘 잡은 기록만 새로 시작
      setRun({ foundFishIds: run.foundFishIds, catches: [] });
      setLastRecord(null);
      goTo('today-sea');
    };

    if (state === 'lost') {
      return (
        <Catch
          lost
          fish={nextFish(game, run)}
          onStop={() => {
            setRun((current) => ({
              ...current,
              missedCount: Math.max(1, current.missedCount ?? 0),
            }));
            goTo('result');
          }}
          onAgain={() => goTo('cast')}
        />
      );
    }

    if (CATCH_STATES.includes(state)) {
      const rarity = RARITY_BY_CATCH_STATE[state];
      const lastFish = lastRecord && findFish(game, lastRecord.fishId);
      const record =
        lastFish && lastFish.rarity === rarity
          ? lastRecord
          : sampleCatch(game, rarity);
      const fish = findFish(game, record.fishId);
      return (
        <Catch
          fish={fish}
          record={record}
          totalFish={game.fish.length}
          onStop={() => goTo('result')}
          onAgain={() => goTo('cast')}
        />
      );
    }

    const openCollection = (from) => {
      setCollectionFrom(from);
      goTo('collection');
    };

    switch (state) {
      case 'collection':
      case 'collection-all': {
        // 게임 안에서 열었으면 지금 도감, 주소로 바로 들어왔으면 예시 판
        const shown =
          played || collectionFrom ? run : sampleRun(game, SAMPLE_CATCH_COUNT);
        return (
          <Collection
            fish={game.fish}
            foundFishIds={shown.foundFishIds}
            allFound={state === 'collection-all'}
            onBack={() => goTo(collectionFrom ?? 'today-sea')}
          />
        );
      }
      case 'result': {
        const shown = played ? run : sampleRun(game, SAMPLE_CATCH_COUNT);
        const catches = shown.catches.map((record) => ({
          fish: findFish(game, record.fishId),
          isNew: record.isNew,
        }));
        return (
          <Result
            catches={catches}
            onAgain={playAgain}
            onCollection={() => openCollection('result')}
          />
        );
      }
      default: {
        // 바다 화면 FS-01~05는 SeaGame 하나가 계속 그려서 단계가 바뀌어도 끊기지 않습니다.
        // 'default'와 모르는 값은 첫 화면(today-sea)
        const phase = SEA_PHASES.includes(state) ? state : 'today-sea';
        return (
          <SeaGame
            phase={phase}
            game={game}
            foundFishIds={run.foundFishIds}
            onFishLost={() => {
              setRun((current) => ({
                ...current,
                missedCount: (current.missedCount ?? 0) + 1,
              }));
              goTo('lost');
            }}
            onStop={() => {
              // 하던 판을 지우고 낚시 첫 화면(오늘의 바다)으로. 찾은 물고기(도감)는 그대로.
              // 이미 첫 화면이면 게임 고르기(/game)로 나감
              clearFishingProgress();
              clearGameResumePath();
              if (phase === 'today-sea') {
                navigate(ROUTES.GAME);
                return;
              }
              setRun({ foundFishIds: run.foundFishIds, catches: [] });
              setLastRecord(null);
              goTo('today-sea');
            }}
            onCollection={() => openCollection('today-sea')}
            onPhaseDone={(done) => {
              if (done === 'reel') handleCaught();
              else goTo(NEXT_SEA_PHASE[done]);
            }}
          />
        );
      }
    }
  }
}

export default FishingPage;
