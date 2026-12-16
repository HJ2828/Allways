import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import { ble } from '../../ble/index.js';
import { isFreshFoot } from '../../ble/myWalkMeasurement.js';
import { createImuStepDetector } from '../../ble/imu.js';
import { getImuMotionConfig } from '../../ble/imuCalibration.js';
import { createStepDetector } from '../../ble/steps.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import StepProgress from '../../components/StepProgress.jsx';
import StepHeader from './StepHeader.jsx';
import { useReveal } from './useReveal.js';
import styles from './WalkView.module.css';

// 4단계 걷기 (state=walk, Figma 하이파이 UI "S-12-4 걷기")
// 들어오면 단계 막대 4번째 칸이 차오르고, 제목 → 이음이(걷는 중) → 진행 막대·안내·버튼이 차례로 나타납니다.
// 실제 BLE 판정기의 유효 걸음을 양발 합계 40걸음까지 셉니다.
// 이음이는 유효 걸음이 들어올 때만 걷습니다.
// 40걸음(기준선, 기능명세서 REQ-05.1)을 채우면 이음이가 정면으로 서서 윙크하고(하이파이 "07 윙크하기"),
// 제목은 "잘했어요!"로 바뀌고, [내 걸음 완성]이 켜집니다.

const TOTAL_STEPS = 40;
const TITLE_MS = 50; // 막대가 차오르기 시작할 때 같이
const IEUMI_MS = 500;
const PROGRESS_MS = 1100; // 진행 막대 · 안내 · 버튼. 이때부터 걸음을 셈
const STEP_MOVE_MS = 500;

function toImuSample(sample) {
  return {
    accelerometer: {
      x: sample.acc[0], y: sample.acc[1], z: sample.acc[2],
    },
    gyroscope: {
      x: sample.gyr[0], y: sample.gyr[1], z: sample.gyr[2],
    },
  };
}

function WalkView() {
  const navigate = useNavigate();
  const { revealClass, count } = useReveal([TITLE_MS, IEUMI_MS, PROGRESS_MS]);
  const [steps, setSteps] = useState(0);
  const [moving, setMoving] = useState(false);
  const stopTimer = useRef(null);
  const counting = count >= 3;

  useEffect(() => {
    if (!counting) return undefined;
    let detectors = {
      left: {
        pressure: createStepDetector('left'),
        imu: createImuStepDetector(getImuMotionConfig('left')),
      },
      right: {
        pressure: createStepDetector('right'),
        imu: createImuStepDetector(getImuMotionConfig('right')),
      },
    };
    let receiving = false;
    const onSamples = (side, samples, lost) => {
      const snapshot = ble.getSnapshot();
      const now = Date.now();
      const bothFresh = isFreshFoot(snapshot.left, now) && isFreshFoot(snapshot.right, now);
      if (!bothFresh) {
        if (receiving) detectors = {
          left: {
            pressure: createStepDetector('left'),
            imu: createImuStepDetector(getImuMotionConfig('left')),
          },
          right: {
            pressure: createStepDetector('right'),
            imu: createImuStepDetector(getImuMotionConfig('right')),
          },
        };
        receiving = false;
        return;
      }
      receiving = true;
      const light = samples.every((sample) => sample.p == null);
      const countValid = light
        ? samples.reduce((count, sample) =>
          count + (detectors[side].imu.push(toImuSample(sample), sample.tsMs) === 'press' ? 1 : 0), 0)
        : detectors[side].pressure.push(samples, lost)
          .filter((step) => step.isValid).length;
      if (!countValid) return;
      setSteps((n) => Math.min(n + countValid, TOTAL_STEPS));
      setMoving(true);
      clearTimeout(stopTimer.current);
      stopTimer.current = setTimeout(() => setMoving(false), STEP_MOVE_MS);
    };
    const unsubscribe = ble.onSamples(onSamples);
    return () => {
      unsubscribe();
      clearTimeout(stopTimer.current);
    };
  }, [counting]);

  const done = steps >= TOTAL_STEPS;

  return (
    <main className={styles.screen}>
      <StepHeader step={4} name="걷기" fill />

      <h2 className={`${styles.title} ${revealClass(1)}`}>
        {done ? (
          // 다 걸으면 칭찬 문구로 바꾸고, 살짝 떠오르며 나타남
          <span key="cheer" className={styles.cheer}>
            잘했어요!
          </span>
        ) : (
          '이제 평소처럼 걸어 보세요'
        )}
      </h2>

      {/* 다 걸으면 제목 아래 안내. 자리는 처음부터 잡아 둬서 나타날 때 아래가 밀리지 않음 */}
      <p className={`${styles.sub} ${done ? styles.cheer : styles.hidden}`}>
        아래 버튼을 눌러서 걸음을 완성해요
      </p>

      <div className={`${styles.character} ${revealClass(2)}`}>
        {/* 걷는 이음이와 윙크 이음이를 같은 자리에 겹쳐 두고, 다 걸으면 윙크 쪽을 보여 줌
            (윙크 영상을 미리 불러 둬서 바뀔 때 비지 않음) */}
        <Ieumi
          motion="walking"
          size={280}
          paused={done || !moving}
          className={done ? styles.hidden : undefined}
        />
        <Ieumi
          motion="wink"
          size={280}
          paused={!done}
          className={`${styles.overlay} ${done ? '' : styles.hidden}`}
        />
      </div>

      <div className={`${styles.status} ${revealClass(3)}`}>
        <StepProgress
          className={styles.progress}
          label="기억하는 중"
          valueText={`${steps}/${TOTAL_STEPS}걸음`}
          value={steps}
          max={TOTAL_STEPS}
        />
        <p className={styles.left}>앞으로 약 {TOTAL_STEPS - steps}걸음</p>
      </div>

      <Button
        className={`${styles.next} ${revealClass(3)}`}
        disabled={!done}
        onClick={() => navigate(`${ROUTES.MY_WALK}?state=done`)}
      >
        내 걸음 완성
      </Button>

      <BottomActions>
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

export default WalkView;
