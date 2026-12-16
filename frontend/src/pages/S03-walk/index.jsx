import { useCallback, useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import {
  getAnalysisProgress,
  areWalkRecordsCleared,
  getDeviceStatus,
  getTodayWalk,
  getWeekWalks,
  getWalkHistory,
  getEmptyWalkHome,
} from '../../api/index.js';
import { getParticipantContext } from '../../api/session.js';
import { liveApiEnabled } from '../../api/transport.js';
import { getDailySummary } from '../../api/analysisServer.js';
import { useScreenState } from '../../hooks/useScreenState.js';
import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import ScreenLoading from '../../components/ScreenLoading.jsx';
import RecordedHomeView from './RecordedHomeView.jsx';
import LiveWalkView from './LiveWalkView.jsx';
import TodayView from './TodayView.jsx';
import ErrorView from './ErrorView.jsx';
import AnalyzingView from './AnalyzingView.jsx';
import OneFootView from './OneFootView.jsx';
import NeedsCalibrationView from './NeedsCalibrationView.jsx';
import SensorCheckView from './SensorCheckView.jsx';
import DayMessageView from './DayMessageView.jsx';

// 화면 데이터를 api/에서 한 번에 받아 옵니다.
// 돌려주는 값: [{ status: 'loading' | 'ready' | 'error', data }, reload]
function useWalkData() {
  const [result, setResult] = useState({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const options = { signal };
    const weekRequest = getWeekWalks(options);
    const visitor = getParticipantContext()?.participantType === 'visitor';
    Promise.all([
      getTodayWalk(options),
      weekRequest,
      getDeviceStatus(),
      getAnalysisProgress(options).catch((error) => {
        if (import.meta.env.DEV && !signal.aborted)
          console.warn('[S-03] 걸음 진행도', error.code);
        return null;
      }),
      weekRequest.then((week) => getEmptyWalkHome({ week, signal })),
      weekRequest
        .then((week) => getWalkHistory({ week, signal }))
        .catch(() => []),
    ])
      .then(async ([today, week, device, analysis, emptyHome, history]) => {
        if (!signal.aborted) {
          setResult({
            status: 'ready',
            data: {
              today,
              week,
              device,
              analysis,
              visitor,
              emptyHome,
              history,
              cleared: areWalkRecordsCleared(),
            },
          });
        }
        if (liveApiEnabled && today && !visitor && !signal.aborted) {
          const summary = await getDailySummary(
            today.date,
            'home',
            signal,
          ).catch(() => null);
          if (!signal.aborted && summary?.textLines[0]) {
            setResult((previous) => ({
              ...previous,
              data: { ...previous.data, homeMessage: summary.textLines[0] },
            }));
          }
        }
      })
      .catch((error) => {
        if (import.meta.env.DEV)
          console.warn('[S-03] 걸음 기록을 받지 못했어요', error);
        if (!signal.aborted) setResult({ status: 'error', data: null });
      });
    return () => {
      controller.abort();
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setResult({ status: 'loading', data: null });
    setAttempt((n) => n + 1);
  }, []);

  return [result, reload];
}

// state별 화면과 상단 그라데이션 (AGENTS.md F7, Figma 각 프레임 기준)
const VIEWS = {
  default: { gradient: 'morning-light', View: RecordedHomeView },
  'no-record': {
    gradient: 'morning-light',
    View: RecordedHomeView,
    props: { noRecord: true },
  },
  details: { gradient: 'morning-light', View: TodayView },
  live: { gradient: 'ambient-light', View: LiveWalkView },
  experimental: {
    gradient: 'morning-light',
    View: TodayView,
    props: { experimental: true },
  },
  analyzing: { gradient: 'focus-light', View: AnalyzingView },
  // props: 화면에 더 넘길 값
  'one-foot': { gradient: 'focus-light', View: OneFootView },
  'needs-calibration': { gradient: 'focus-light', View: NeedsCalibrationView },
  'sensor-check': { gradient: 'rose-alert-light', View: SensorCheckView },
  'rest-day': {
    gradient: 'quiet-light',
    View: DayMessageView,
    props: { kind: 'rest-day' },
  },
  back: {
    gradient: 'ambient-light',
    View: DayMessageView,
    props: { kind: 'back' },
  },
};

// S-03 오늘의 걸음. 지원하는 ?state= 값은 README.md를 봅니다.
function WalkPage() {
  const { key: entryKey } = useLocation();
  const requested = useScreenState();
  const [, setSearchParams] = useSearchParams();
  const [{ status, data }, reload] = useWalkData();

  const failed = requested !== 'live' && (
    status === 'error' ||
    requested === 'error' ||
    (requested === 'analyzing' && data && !data.analysis)
  );
  // 모르는 state 값이면 기본 상태로 보여줍니다.
  const { gradient, View, props } =
    data && !data.today && requested !== 'live'
      ? VIEWS['no-record']
      : (VIEWS[requested] ?? VIEWS.default);

  // "다시 시도": 다시 불러옵니다. ?state=error로 들어온 경우에는 기본 상태로 돌아갑니다.
  const retry = () => {
    if (requested === 'error') setSearchParams({}, { replace: true });
    reload();
  };

  return (
    <HeroGradient variant={failed ? 'morning-light' : gradient}>
      <AppBar title={View === LiveWalkView ? '실시간 걸음' : '오늘의 걸음'} />
      {failed && <ErrorView onRetry={retry} />}
      {!failed && status === 'loading' && requested !== 'live' && (
        <ScreenLoading />
      )}
      {!failed && (data || requested === 'live') && (
        <View
          key={View === RecordedHomeView ? entryKey : undefined}
          data={data}
          {...props}
        />
      )}
    </HeroGradient>
  );
}

export default WalkPage;
