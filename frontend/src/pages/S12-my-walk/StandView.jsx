import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import { ble } from '../../ble/index.js';
import { getMyWalkBaseline, isFreshFoot, matchesStandingPose } from '../../ble/myWalkMeasurement.js';
import { getImuCalibration, imuPitch, imuRoll, saveImuPose } from '../../ble/imuCalibration.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import InsoleMap from '../../components/InsoleMap.jsx';
import StepHeader from './StepHeader.jsx';
import { useReveal } from './useReveal.js';
import styles from './StandView.module.css';

// S-12-3 두 발 서기. 같은 화면에서 까치발 → 뒤꿈치 → 바깥쪽 순서로 확인합니다.
// 양발의 실제 압력 분포가 현재 자세에 3초 연속 맞을 때 통과합니다.

const STANDS = [
  {
    id: 'tiptoe',
    label: '까치발 서기',
    title: '까치발로 서 주세요',
    guide: '의자나 벽을 잡고 뒤꿈치를 살짝 들어요',
    motion: 'tiptoe', // 20 까치발 서기
    insole: 'forefoot',
    area: '발 앞쪽',
    hint: '발 앞쪽 두 곳이 눌리면 통과예요',
  },
  {
    id: 'heel',
    label: '뒤꿈치로 서기',
    title: '뒤꿈치로 서 주세요',
    guide: '의자나 벽을 잡고 발 앞쪽을 살짝 들어요',
    motion: 'heel-stand', // 21 뒤꿈치로 서기
    insole: 'heel',
    area: '뒤꿈치',
    hint: '뒤꿈치 쪽이 눌리면 통과예요',
  },
  {
    id: 'outer',
    label: '발 바깥쪽으로 서기',
    title: '발 바깥쪽으로 서 주세요',
    guide: '의자나 벽을 잡고 발 안쪽을 살짝 들어요',
    motion: 'outer-edge-stand', // 22 발 바깥쪽으로 서기
    insole: 'outer',
    area: '발 바깥쪽',
    hint: '발 바깥쪽이 눌리면 통과예요',
  },
];

const CHECK_MS = 3000;
const PASS_PAUSE_MS = 1000;
const MOTION_FALLBACK_MS = 1800; // 영상 종료 이벤트가 없어도 다음 자세를 시작합니다.
const TITLE_MS = 50;
const GUIDE_MS = 350;
const FIGURE_MS = 500; // 이음이와 깔창 (이음이는 이때부터 1.2초 뒤 자세에 닿음)
const CHECK_REVEAL_MS = 1700; // 첫 진입 때만 확인 목록과 안내를 차례로 보여 줍니다.
const REVEAL_TIMES = [TITLE_MS, GUIDE_MS, FIGURE_MS, CHECK_REVEAL_MS];
const POSE_AT = 1.2; // 영상에서 자세가 가장 뚜렷한 장면(초). 세 영상 모두 0.7~1.7초 동안 자세 유지
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

const BADGE = {
  before: { text: '확인 전', className: styles.badgeBefore },
  checking: { text: '확인 중', className: styles.badgeChecking },
  passed: { text: '통과', className: styles.badgePassed },
};

function StandView({ initialStand }) {
  const navigate = useNavigate();
  const initialOrder = STANDS.findIndex((stand) => stand.id === initialStand);
  const [order, setOrder] = useState(initialOrder);
  const [passedCount, setPassedCount] = useState(initialOrder);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia(REDUCED_MOTION).matches,
  );
  const finishMotion = useRef(null);
  const latest = useRef({ left: null, right: null });
  const imuSamples = useRef({ left: [], right: [] });
  const lightSeen = useRef({ left: false, right: false });
  const stand = STANDS[order];
  const nextStand = STANDS[order + 1];
  const passed = passedCount > order;
  const allPassed = passedCount === STANDS.length;
  const isLastStand = order === STANDS.length - 1;
  const { revealClass, count } = useReveal(REVEAL_TIMES);
  const checking = count >= 4;

  useEffect(() => {
    const preference = window.matchMedia(REDUCED_MOTION);
    const sync = () => setReducedMotion(preference.matches);
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);

  useEffect(() => ble.onSamples((side, samples) => {
    const last = samples.findLast((sample) => sample.p);
    if (last) latest.current[side] = { pressure: last.p, at: Date.now() };
    const imu = samples.filter((sample) => !sample.p);
    if (imu.length) {
      lightSeen.current[side] = true;
      latest.current[side] = { sample: imu.at(-1), at: Date.now() };
      imuSamples.current[side].push(...imu);
      imuSamples.current[side] = imuSamples.current[side].slice(-160);
    }
  }), []);

  useEffect(() => {
    if (!checking || passed) return undefined;
    let heldAt = null;
    const check = () => {
      const now = Date.now();
      const snapshot = ble.getSnapshot();
      const light = ['left', 'right'].every((side) =>
        lightSeen.current[side] || (snapshot[side].info?.packetFmt ?? 0) >= 0x10,
      );
      const valid = ['left', 'right'].every((side) => {
        const sample = latest.current[side];
        if (!isFreshFoot(snapshot[side], now) || !sample || now - sample.at > 1200) return false;
        if (light) {
          const pitch = imuPitch(sample.sample);
          const neutral = getImuCalibration(side).neutralPitchDeg ?? 0;
          const delta = pitch - neutral;
          if (stand.id === 'tiptoe') return delta >= 5;
          if (stand.id === 'heel') return delta <= -5;
          const roll = imuRoll(sample.sample);
          const neutralRoll = getImuCalibration(side).neutralRollDeg ?? 0;
          const targetRoll = getImuCalibration(side).outerRollDeg;
          return Number.isFinite(roll) && Number.isFinite(targetRoll)
            ? Math.abs(roll - neutralRoll) >= Math.max(2.5, Math.abs(targetRoll - neutralRoll) * 0.4)
            : Math.abs(sample.sample?.acc?.[1] ?? 0) >= 0.05;
        }
        return matchesStandingPose(stand.id, sample.pressure, getMyWalkBaseline(side));
      });
      if (!valid) {
        heldAt = null;
        return;
      }
      heldAt ??= now;
      if (now - heldAt >= CHECK_MS) {
        if (light) {
          for (const side of ['left', 'right']) saveImuPose(side, stand.id, imuSamples.current[side]);
        }
        setPassedCount(order + 1);
      }
    };
    const timer = setInterval(check, 100);
    return () => clearInterval(timer);
  }, [checking, order, passed, stand.id]);

  useEffect(() => {
    if (!passed || isLastStand) return undefined;
    const advance = () => setOrder(order + 1);
    const earliest = performance.now() + PASS_PAUSE_MS;
    let timer = setTimeout(
      advance,
      reducedMotion ? PASS_PAUSE_MS : MOTION_FALLBACK_MS,
    );
    finishMotion.current = () => {
      clearTimeout(timer);
      timer = setTimeout(advance, Math.max(0, earliest - performance.now()));
    };
    return () => {
      clearTimeout(timer);
      finishMotion.current = null;
    };
  }, [order, passed, isLastStand, reducedMotion]);

  const statusOf = (index) => {
    if (index < passedCount) return 'passed';
    return index === order ? 'checking' : 'before';
  };

  return (
    <main className={styles.screen}>
      <StepHeader
        step={3}
        name={`확인 동작 ${order + 1}/${STANDS.length}`}
        fill={initialOrder === 0}
      />

      <h2 className={`${styles.title} ${revealClass(1)}`} aria-live="polite">
        {stand.title}
      </h2>
      <p className={`${styles.guide} ${revealClass(2)}`}>{stand.guide}</p>

      <div className={`${styles.figure} ${revealClass(3)}`}>
        <div className={styles.character} aria-hidden="true">
          {/* 다음 영상을 같은 자리에 미리 불러옵니다. 지금 동작은 통과 뒤 선 자세까지 재생합니다. */}
          {(nextStand ? [stand, nextStand] : [stand]).map((pose) => {
            const active = pose.id === stand.id;
            return (
              <div
                key={pose.id}
                className={`${styles.motionLayer} ${active ? styles.activeMotion : ''}`}
              >
                <Ieumi
                  motion={pose.motion}
                  size={193}
                  loop={false}
                  paused={!active || count < 3 || reducedMotion}
                  holdAt={active && !passed ? POSE_AT : undefined}
                  onEnded={active ? () => finishMotion.current?.() : undefined}
                />
              </div>
            );
          })}
        </div>
        {/* 아래는 닿지 않은 깔창, 위에 눌려야 하는 곳 그림을 3초 동안 서서히 겹침 */}
        <div
          className={styles.insoles}
          role="img"
          aria-label={`인솔에서 눌려야 하는 곳: ${stand.area}`}
        >
          <InsoleMap state="none" showLabels={false} className={styles.map} />
          {STANDS.map((pose) => {
            const active = checking && pose.id === stand.id;
            return (
              <InsoleMap
                key={pose.id}
                state={pose.insole}
                showLabels={false}
                className={`${styles.map} ${styles.pressed} ${active ? styles.pressing : ''} ${active && passed ? styles.confirmed : ''}`}
              />
            );
          })}
        </div>
      </div>

      <Card className={`${styles.card} ${revealClass(4)}`}>
        <ul className={styles.list}>
          {STANDS.map(({ id, label }, index) => {
            const badge = BADGE[statusOf(index)];
            return (
              <li
                key={id}
                className={`${styles.row} ${index === order ? styles.current : ''}`}
              >
                <span>{label}</span>
                <span className={`${styles.badge} ${badge.className}`}>
                  {badge.text}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <p className={`${styles.hint} ${revealClass(4)}`}>{stand.hint}</p>

      <Button
        className={`${styles.next} ${revealClass(4)}`}
        disabled={!allPassed}
        onClick={() => navigate(`${ROUTES.MY_WALK}?state=walk`)}
      >
        다음: 평소처럼 걷기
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

export default StandView;
