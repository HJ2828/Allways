import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import {
  getSensitivityCalibration,
  getCalibrationSensitivityId,
  saveCalibrationSensitivity,
} from '../../api/index.js';
import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import InsoleMap from '../../components/InsoleMap.jsx';
import { liveApiEnabled } from '../../api/transport.js';
import LiveCalibration from './LiveCalibration.jsx';
import LoadError from './LoadError.jsx';
import styles from './SensitivityPage.module.css';

const LEVELS = ['low', 'normal', 'high'];

function SensitivityView({
  initialValue,
  options,
  onComplete,
  saving,
  failed,
}) {
  const [value, setValue] = useState(initialValue);
  const option = options.find(
    (item) => item.id === getCalibrationSensitivityId(value),
  );
  const warning = value < 25 || value > 75 ? option.warning : null;
  const message = warning ?? option;
  const complete = () => onComplete(value);
  return (
    <main className={styles.sensitivity}>
      <h1>감도 보정</h1>
      <p className={styles.instruction}>발바닥 센서의 감도를 설정해 주세요.</p>
      <figure className={styles.figure}>
        <InsoleMap sensitivityValue={value} className={styles.heatmap} />
        <figcaption>감도에 따른 반응 예시</figcaption>
      </figure>
      <div className={styles.slider}>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={value}
          aria-label="센서 감도"
          aria-valuetext={`${option.label}, ${value}%`}
          disabled={saving}
          onChange={(event) => setValue(event.target.valueAsNumber)}
          style={{
            '--sensitivity-progress': `${value}%`,
          }}
        />
        <div className={styles.levels}>
          {options.map((item) => (
            <Button
              key={item.id}
              variant="ghost"
              size="medium"
              aria-pressed={item.id === option.id}
              disabled={saving}
              onClick={() => setValue(item.value)}
              style={{ '--level-position': `${item.value}%` }}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>
      <div
        className={styles.message}
        data-warning={Boolean(warning)}
        aria-live="polite"
        aria-atomic="true"
      >
        <h2>{message.message}</h2>
        <p>
          {message.guidance.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </p>
      </div>
      {failed && (
        <div className={styles.saveError}>
          <LoadError onRetry={complete} />
        </div>
      )}
      <BottomActions>
        <Button disabled={saving} aria-busy={saving} onClick={complete}>
          보정 완료
        </Button>
      </BottomActions>
    </main>
  );
}

export default function CalibrationPage() {
  return liveApiEnabled ? <LiveCalibration /> : <SensitivityPage />;
}

function SensitivityPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requested = params.get('state') || 'default';
  const [result, setResult] = useState({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const savingRef = useRef(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    getSensitivityCalibration()
      .then((calibration) => {
        if (active)
          setResult({ status: 'ready', data: { calibration } });
      })
      .catch(() => {
        if (active) setResult({ status: 'error', data: null });
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [requested]);

  const done = requested === 'done';
  const adjusting = LEVELS.includes(requested);
  const option = result.data?.calibration.options.find(
    (item) => item.id === requested,
  );
  const showState = (state, replace = false) => {
    setSaveFailed(false);
    setParams({ state }, { replace });
  };

  const complete = async (value) => {
    if (!option || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveFailed(false);
    try {
      const sensitivity = getCalibrationSensitivityId(value);
      await saveCalibrationSensitivity(sensitivity, value);
      if (mounted.current) {
        setResult((current) => ({
          ...current,
          data: {
            ...current.data,
            calibration: {
              ...current.data.calibration,
              saved: sensitivity,
              savedValue: value,
            },
          },
        }));
        showState('done');
      }
    } catch {
      if (mounted.current) setSaveFailed(true);
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const body = (
    <>
      <AppBar
        title={done ? '보정 완료' : undefined}
        onClose={done ? undefined : () => navigate(ROUTES.WALK)}
      />
      {result.status === 'loading' && (
        <main className={styles.loading} aria-busy="true" />
      )}
      {result.status === 'error' && (
        <main className={styles.loading}>
          <LoadError
            onRetry={() => {
              setResult({ status: 'loading', data: null });
              setAttempt((value) => value + 1);
            }}
          />
        </main>
      )}
      {result.status === 'ready' &&
        (done ? (
          <main className={styles.done}>
            <div className={styles.doneBody}>
              <Ieumi motion="nod" size={230} />
              <h1>센서 보정이 끝났어요</h1>
            </div>
            <BottomActions>
              <Button onClick={() => navigate(ROUTES.WALK)}>걸음 보기</Button>
              <Button
                variant="ghost"
                size="medium"
                onClick={() => navigate(ROUTES.DEVICE)}
              >
                기기로
              </Button>
            </BottomActions>
          </main>
        ) : adjusting && option ? (
          <SensitivityView
            key={requested}
            initialValue={
              requested === result.data.calibration.saved
                ? result.data.calibration.savedValue
                : option.value
            }
            options={result.data.calibration.options}
            onComplete={complete}
            saving={saving}
            failed={saveFailed}
          />
        ) : (
          <main className={styles.start}>
            <div className={styles.startBody}>
              <Ieumi motion="nod" size={230} />
              <h1>보정하기</h1>
              <p>센서의 세기를 보정해요</p>
            </div>
            <BottomActions>
              <Button onClick={() => showState(result.data.calibration.saved)}>
                시작하기
              </Button>
            </BottomActions>
          </main>
        ))}
    </>
  );

  return (
    <div className={styles.page}>
      {done ? (
        <HeroGradient variant="ambient-light">{body}</HeroGradient>
      ) : (
        body
      )}
    </div>
  );
}
