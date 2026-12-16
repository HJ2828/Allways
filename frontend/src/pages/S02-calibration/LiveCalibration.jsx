import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import {
  getCalibrationSteps,
  saveStandingCalibration,
} from '../../api/calibration.js';
import { standingCalibrationChannels } from '../../api/calibrationMeasurement.js';
import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import DoneView from './DoneView.jsx';
import IntroView from './IntroView.jsx';
import RetryView from './RetryView.jsx';
import StepView from './StepView.jsx';
import { STEP_ORDER, nextStateOf } from './steps.js';
import styles from './SensitivityPage.module.css';

const firstStep = STEP_ORDER[0];

export default function LiveCalibration() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [stage, setStage] = useState('default');
  const [viewData, setViewData] = useState({ status: 'loading' });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [retry, setRetry] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const zero = useRef({});
  const draft = useRef(null);
  const saveRequest = useRef(null);

  useEffect(() => {
    let active = true;
    getCalibrationSteps()
      .then((steps) => {
        if (active) setViewData({ status: 'ready', data: { steps } });
      })
      .catch(() => {
        if (active) setViewData({ status: 'error' });
      });
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  useEffect(() => () => saveRequest.current?.abort(), []);

  const show = useCallback(
    (state) => {
      setStage(state);
      setParams(state === 'default' ? {} : { state }, { replace: true });
    },
    [setParams],
  );
  const view = (params.get('state') || 'default') === stage ? stage : 'default';

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [view]);

  const reload = () => {
    setViewData({ status: 'loading' });
    setLoadAttempt((value) => value + 1);
  };

  const start = () => {
    zero.current = {};
    draft.current = null;
    setOutcome(null);
    setSaveFailed(false);
    show(firstStep);
  };

  const onMeasured = useCallback(
    (stepId, measurement) => {
      const reject = (reason) => {
        setRetry({ stepId, reason });
        show('retry');
        return false;
      };
      if (measurement.reason) return reject(measurement.reason);
      if (stepId !== 'stand') {
        Object.assign(zero.current, measurement.readings);
        return true;
      }

      const channels = standingCalibrationChannels(
        zero.current,
        measurement.readings,
      );
      if (!channels) return reject('load');
      draft.current = {
        clientCalibrationId: crypto.randomUUID(),
        calibratedAt: new Date().toISOString(),
        channels,
      };
      return true;
    },
    [show],
  );

  const next = async () => {
    const nextState = nextStateOf(view);
    if (nextState !== 'done') {
      show(nextState);
      return;
    }
    if (!draft.current || saveRequest.current) return;

    const controller = new AbortController();
    saveRequest.current = controller;
    setSaving(true);
    setSaveFailed(false);
    try {
      const saved = await saveStandingCalibration(draft.current, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setOutcome(saved);
      show('done');
    } catch {
      if (!controller.signal.aborted) setSaveFailed(true);
    } finally {
      saveRequest.current = null;
      if (!controller.signal.aborted) setSaving(false);
    }
  };

  if (view === 'default') {
    return (
      <div className={styles.page}>
        <AppBar onClose={() => navigate(ROUTES.WALK)} />
        <IntroView status={viewData.status} onRetry={reload} onStart={start} />
      </div>
    );
  }

  const done = view === 'done';
  return (
    <HeroGradient variant={done ? 'ambient-light' : 'focus-light'}>
      <AppBar title={done && outcome === 'saved' ? '보정 완료' : '센서 보정'} />
      {done ? (
        <DoneView outcome={outcome} />
      ) : view === 'retry' ? (
        <RetryView reason={retry.reason} onRetry={() => show(retry.stepId)} />
      ) : (
        <StepView
          key={view}
          {...viewData}
          stepId={view}
          onRetry={reload}
          onMeasured={onMeasured}
          onNext={next}
          onCancel={() => show('default')}
          saving={saving}
          saveFailed={saveFailed}
        />
      )}
    </HeroGradient>
  );
}
