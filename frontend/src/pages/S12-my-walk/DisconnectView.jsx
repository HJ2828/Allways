import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import InsoleC4 from '../../components/InsoleC4.jsx';
import StepHeader from './StepHeader.jsx';
import { PAUSE_STEPS } from './pauseSteps.js';
import { useReveal } from './useReveal.js';
import styles from './DisconnectView.module.css';

// 다시 연결된 것으로 보여 줄 때까지, 그 뒤 하던 단계로 돌아갈 때까지 (ms)
// 실제 블루투스 연결은 이번 범위가 아니라서 시간이 지나면 다시 연결된 것으로 보여 줍니다.
const RECONNECT_MS = 4000;
const RESUME_MS = 1200;

// S-12-6 연결 끊김 (Figma 하이파이 "S-12-6 연결 끊김")
// from: 끊겼을 때 하던 단계(?state= 값). 막대와 "○○부터 이어서 해요"가 그 단계에 맞춰 바뀝니다.
function DisconnectView({ from }) {
  const navigate = useNavigate();
  const pause = PAUSE_STEPS[from] ?? PAUSE_STEPS.lift;
  const { revealClass } = useReveal([300, 600, 900, 1200]);
  const [reconnected, setReconnected] = useState(false);

  useEffect(() => {
    if (!reconnected) {
      const timer = setTimeout(() => setReconnected(true), RECONNECT_MS);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(
      () =>
        navigate(`${ROUTES.MY_WALK}?state=${pause.resume}`, { replace: true }),
      RESUME_MS,
    );
    return () => clearTimeout(timer);
  }, [reconnected, navigate, pause.resume]);

  return (
    <main className={styles.screen}>
      <StepHeader step={pause.step} name={pause.name} paused />

      <h2 className={`${styles.title} ${revealClass(1)}`}>
        인솔 연결을 확인하고 있어요
      </h2>
      <p className={`${styles.body} ${revealClass(1)}`}>
        신발을 신은 채로 잠시만 기다려 주세요
      </p>

      <div className={`${styles.character} ${revealClass(2)}`}>
        <Ieumi motion="loading" size={190} />
      </div>

      <div className={`${styles.feet} ${revealClass(3)}`}>
        <div className={styles.foot}>
          <InsoleC4 side="left" state="standing" className={styles.insole} />
          <span className={styles.footLabel}>왼발</span>
        </div>
        <div className={styles.foot}>
          <span className={styles.insoleBox}>
            <InsoleC4
              side="right"
              state="none"
              className={`${styles.insole} ${styles.searching} ${reconnected ? styles.hidden : ''}`}
            />
            <InsoleC4
              side="right"
              state="standing"
              className={`${styles.insole} ${styles.overlay} ${reconnected ? '' : styles.hidden}`}
            />
          </span>
          <span
            className={`${styles.footLabel} ${reconnected ? '' : styles.footLabelStrong}`}
            aria-live="polite"
          >
            {reconnected ? '오른발' : '오른발 · 찾는 중'}
          </span>
        </div>
      </div>

      <p className={`${styles.resume} ${revealClass(4)}`}>
        다시 연결되면 {pause.name}부터 이어서 해요
      </p>

      <BottomActions>
        <Button onClick={() => navigate(`${ROUTES.DEVICE}?state=S-01c-2`)}>
          기기 화면에서 확인하기
        </Button>
        <Button
          variant="ghost"
          size="medium"
          onClick={() => navigate(ROUTES.MY_WALK)}
        >
          그만하기
        </Button>
      </BottomActions>
    </main>
  );
}

export default DisconnectView;
