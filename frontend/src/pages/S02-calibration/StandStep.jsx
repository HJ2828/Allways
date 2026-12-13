import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import InsoleMap from '../../components/InsoleMap.jsx';
import { finishCalibration } from '../../sensor/insole.js';
import StepBar from './StepBar.jsx';
import { CHECK_STEPS, STEP_INSOLE, STEP_MOTION, nextStateOf } from './steps.js';
import { useReveal } from './useReveal.js';
import styles from './StandStep.module.css';

// 3단계 센서 반응 확인 (state=tiptoe | heel | outer-edge)
// 화면 구성은 S-12 "두 발 서기"(S12-my-walk/StandView.jsx)를 복사했습니다 (팀장 결정).
// 1. 단계 막대는 바로 보이고(까치발 화면에서는 3번째 칸이 차오름), 제목 → 안내 → 이음이와 깔창 → 확인 목록이 차례로 나타납니다.
// 2. 이음이는 그 자세(까치발 등)가 되면 멈춰서 그대로 있습니다.
// 3. 지금 동작은 "확인 중"으로 holdSec초 동안 있고, 그동안 깔창의 눌려야 하는 곳이 서서히 붉어집니다.
// 4. 시간이 지나면 "통과"로 바뀌고, 이음이는 선 자세로 돌아오고, 다음 버튼이 켜집니다.
// 실제 눌림 확인은 이번 범위가 아니라서 시간이 지나면 통과로 보여 줍니다.
// step: CalibrationStep (제목·안내·버튼 글자·확인 시간)

// 확인 목록 이름과 통과 안내 (S-12 문구 그대로)
const CHECKS = {
  tiptoe: {
    label: '까치발 서기',
    area: '발 앞쪽',
    hint: '발 앞쪽 두 곳이 눌리면 통과예요',
  },
  heel: {
    label: '뒤꿈치로 서기',
    area: '뒤꿈치',
    hint: '뒤꿈치 쪽이 눌리면 통과예요',
  },
  'outer-edge': {
    label: '발 바깥쪽으로 서기',
    area: '발 바깥쪽',
    hint: '발 바깥쪽이 눌리면 통과예요',
  },
};

// 보정 단계 묶음 (첫 화면 단계 안내와 같음): 1 발 들기 · 2 두 발 서기 · 3 센서 반응 확인
const GROUP = 3;
const GROUP_TOTAL = 3;

const TITLE_MS = 50;
const GUIDE_MS = 350;
const FIGURE_MS = 500; // 이음이와 깔창 (이음이는 이때부터 1.2초 뒤 자세에 닿음)
const CHECK_MS = 1700; // 확인 목록 · 안내 · 다음 버튼. 이때부터 확인 시작
const POSE_AT = 1.2; // 영상에서 자세가 가장 뚜렷한 장면(초). 세 영상 모두 0.7~1.7초 동안 자세 유지

const BADGE = {
  before: { text: '확인 전', className: styles.badgeBefore },
  checking: { text: '확인 중', className: styles.badgeChecking },
  passed: { text: '통과', className: styles.badgePassed },
};

function StandStep({ step }) {
  const [, setSearchParams] = useSearchParams();
  const order = CHECK_STEPS.indexOf(step.id);
  const check = CHECKS[step.id];
  const { revealClass, count } = useReveal([
    TITLE_MS,
    GUIDE_MS,
    FIGURE_MS,
    CHECK_MS,
  ]);
  const checking = count >= 4;
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    if (!checking) return undefined;
    const timer = setTimeout(() => setPassed(true), step.holdSec * 1000);
    return () => clearTimeout(timer);
  }, [checking, step.holdSec]);

  // 마지막 확인(바깥쪽)을 통과하면 보정값을 저장하고 새 보정으로 판정을 이어갑니다 (깔창이 연결돼 있을 때만)
  useEffect(() => {
    if (passed && order === CHECK_STEPS.length - 1) finishCalibration('calibration');
  }, [passed, order]);

  // 목록의 상태: 앞 동작은 통과, 지금 동작은 확인 중 → 통과, 뒤 동작은 확인 전
  const statusOf = (index) => {
    if (index < order) return 'passed';
    if (index > order) return 'before';
    return passed ? 'passed' : 'checking';
  };

  return (
    <main className={styles.screen}>
      <StepBar
        step={GROUP}
        total={GROUP_TOTAL}
        name={`확인 동작 ${order + 1}/${CHECK_STEPS.length}`}
        fill={order === 0}
      />

      <h2 className={`${styles.title} ${revealClass(1)}`}>{step.title}</h2>
      <p className={`${styles.guide} ${revealClass(2)}`}>{step.instruction}</p>

      <div className={`${styles.figure} ${revealClass(3)}`}>
        <div className={styles.character}>
          {/* 자세가 되면 멈춤 → 통과하면 이어서 재생해 선 자세로 */}
          <Ieumi
            motion={STEP_MOTION[step.id]}
            size={193}
            loop={false}
            paused={count < 3}
            holdAt={passed ? undefined : POSE_AT}
          />
        </div>
        {/* 아래는 닿지 않은 깔창, 위에 눌려야 하는 곳 그림을 확인 시간 동안 서서히 겹침 */}
        <div
          className={styles.insoles}
          role="img"
          aria-label={`인솔에서 눌려야 하는 곳: ${check.area}`}
        >
          <InsoleMap state="none" showLabels={false} className={styles.map} />
          <InsoleMap
            state={STEP_INSOLE[step.id]}
            showLabels={false}
            className={`${styles.map} ${styles.pressed} ${checking ? styles.pressing : ''}`}
          />
        </div>
      </div>

      <Card className={`${styles.card} ${revealClass(4)}`}>
        <ul className={styles.list}>
          {CHECK_STEPS.map((id, index) => {
            const badge = BADGE[statusOf(index)];
            return (
              <li
                key={id}
                className={`${styles.row} ${index === order ? styles.current : ''}`}
              >
                <span>{CHECKS[id].label}</span>
                <span className={`${styles.badge} ${badge.className}`}>
                  {badge.text}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <p className={`${styles.hint} ${revealClass(4)}`}>{check.hint}</p>

      <Button
        className={`${styles.next} ${revealClass(4)}`}
        disabled={!passed}
        onClick={() => setSearchParams({ state: nextStateOf(step.id) })}
      >
        {step.nextLabel}
      </Button>

      <BottomActions>
        <Button
          variant="ghost"
          size="medium"
          onClick={() => setSearchParams({})}
        >
          그만하기
        </Button>
      </BottomActions>
    </main>
  );
}

export default StandStep;
