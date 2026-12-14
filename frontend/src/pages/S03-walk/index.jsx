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
import { useScreenState } from '../../hooks/useScreenState.js';
import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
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
    let active = true;
    Promise.all([
      getTodayWalk(),
      getWeekWalks(),
      getDeviceStatus(),
      getAnalysisProgress(),
      getEmptyWalkHome(),
      getWalkHistory(),
    ])
      .then(([today, week, device, analysis, emptyHome, history]) => {
        if (active)
          setResult({
            status: 'ready',
            data: {
              today,
              week,
              device,
              analysis,
              emptyHome,
              history,
              cleared: areWalkRecordsCleared(),
            },
          });
      })
      .catch((error) => {
        if (import.meta.env.DEV)
          console.warn('[S-03] 걸음 기록을 받지 못했어요', error);
        if (active) setResult({ status: 'error', data: null });
      });
    return () => {
      active = false;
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

  const failed = status === 'error' || requested === 'error';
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
      <AppBar
        title={View === LiveWalkView ? '실시간 걸음' : '오늘의 걸음'}
      />
      {failed && <ErrorView onRetry={retry} />}
      {!failed && data && (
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
