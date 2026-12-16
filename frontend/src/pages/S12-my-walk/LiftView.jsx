import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import { ble } from '../../ble/index.js';
import { getMyWalkBaseline, isFreshFoot, isWholeFootLifted } from '../../ble/myWalkMeasurement.js';
import { getImuCalibration, imuPitch, saveImuPose } from '../../ble/imuCalibration.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import CountdownRing from './CountdownRing.jsx';
import StepHeader from './StepHeader.jsx';
import { useReveal } from './useReveal.js';
import styles from './LiftView.module.css';

// 2단계 발 들기 (Figma 하이파이 UI "S-12-2 발 들기" 두 장: 왼발 → 오른발)
// side="left"  (state=lift)      : 들어오면 단계 막대 2번째 칸이 차오르고, 동시에 제목이 떠오릅니다.
// side="right" (state=lift-right): 막대는 이미 차 있고, 제목부터 떠오릅니다.
// 이음이가 발을 든 뒤 실제 인솔 값이 서 있기 기준보다 낮아진 채 3초 유지되어야 통과합니다.
// 이음이 그림은 하이파이 UI 그대로: 마주 보고 따라 하도록 왼발 화면에 "오른발 들어 올리기",
// 오른발 화면에 "왼발 들어 올리기"를 씁니다.

const SIDES = {
  left: {
    foot: '왼발',
    motion: 'lift-right', // 11 오른발 들어 올리기 (하이파이 UI 그대로)
    nextLabel: '다음: 오른발 들기',
    nextState: 'lift-right',
  },
  right: {
    foot: '오른발',
    motion: 'lift-left', // 10 왼발 들어 올리기 (하이파이 UI 그대로)
    nextLabel: '다음: 까치발로 서기',
    nextState: 'tiptoe', // S-12-3 두 발 서기 · 까치발 (만들 예정)
  },
};

const HOLD_SECONDS = 3;
const HOLD_MS = HOLD_SECONDS * 1000;
const ACQUIRE_MS = 3000;
const INTERRUPT_MS = 250;
const TITLE_MS = 50; // 막대가 차오르기 시작할 때 같이
const IEUMI_MS = 500;
const TIMER_MS = 1100; // 타이머 · "초 남았어요" · 다음 버튼
const LIFT_FALLBACK_MS = 2600; // 영상이 안 될 때(정지 그림)도 타이머가 돌도록
const LOWER_RATE = 2; // 발 내리기: 들어 올리기(1.6초)를 두 배 빠르게 거꾸로 = 0.8초

function LiftView({ side = 'left' }) {
  const { foot, motion, nextLabel, nextState } = SIDES[side];
  const navigate = useNavigate();
  const { revealClass, count } = useReveal([TITLE_MS, IEUMI_MS, TIMER_MS]);
  const [lifted, setLifted] = useState(false); // 이음이가 발을 다 들었는지
  const [remaining, setRemaining] = useState(HOLD_SECONDS);
  const [phase, setPhase] = useState('waiting');
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ left: null, right: null });
  const imuReadings = useRef({ left: [], right: [] });
  const lightSeen = useRef({ left: false, right: false });
  const timing = useRef({ startedAt: null, heldAt: null, invalidAt: null });

  useEffect(() => {
    const timer = setTimeout(() => setLifted(true), LIFT_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [attempt]);

  useEffect(() => ble.onSamples((foot, samples) => {
    const last = samples.findLast((sample) => sample.p);
    const imu = samples.findLast((sample) => !sample.p);
    if (last) latest.current[foot] = { pressure: last.p, at: Date.now() };
    if (imu) {
      lightSeen.current[foot] = true;
      latest.current[foot] = { sample: imu, at: Date.now() };
      imuReadings.current[foot].push(imu);
      imuReadings.current[foot] = imuReadings.current[foot].slice(-160);
    }
  }), []);

  const running = lifted && count >= 3 && phase !== 'failed' && phase !== 'success';

  useEffect(() => {
    if (!running) return undefined;
    const tick = () => {
      const now = Date.now();
      const clock = timing.current;
      clock.startedAt ??= now;
      const snapshot = ble.getSnapshot();
      const other = side === 'left' ? 'right' : 'left';
      const foot = latest.current[side];
      const support = latest.current[other];
      const hasPackets = isFreshFoot(snapshot[side], now) &&
        isFreshFoot(snapshot[other], now) &&
        foot && now - foot.at <= 1200 &&
        support && now - support.at <= 1200;
      const light = lightSeen.current[side] && lightSeen.current[other];
      const neutral = getImuCalibration(side).neutralPitchDeg;
      const currentPitch = light ? imuPitch(foot?.sample) : null;
      const liftedNow = hasPackets && light && Number.isFinite(neutral) && Number.isFinite(currentPitch)
        ? Math.abs(currentPitch - neutral) >= 5
        : hasPackets && !light && isWholeFootLifted(foot.pressure, getMyWalkBaseline(side));
      const supportBaseline = getMyWalkBaseline(other);
      const supportLoaded = light ? hasPackets : hasPackets && supportBaseline &&
        support.pressure.reduce((sum, value) => sum + value, 0) >=
          supportBaseline.reduce((sum, value) => sum + value, 0) * 0.5;
      if (liftedNow && supportLoaded) {
        clock.invalidAt = null;
        clock.heldAt ??= now;
        setPhase('holding');
        const left = Math.max(0, HOLD_MS - (now - clock.heldAt));
        setRemaining(Math.ceil(left / 1000));
        if (left === 0) {
          if (light) saveImuPose(side, 'lift', imuReadings.current[side]);
          setPhase('success');
        }
      } else if (clock.heldAt != null) {
        clock.invalidAt ??= now;
        if (now - clock.invalidAt >= INTERRUPT_MS) {
          clock.heldAt = null;
          if (now - clock.startedAt >= ACQUIRE_MS) {
            setRemaining(0);
            setPhase('failed');
          } else {
            setRemaining(Math.ceil((ACQUIRE_MS - (now - clock.startedAt)) / 1000));
            setPhase('acquiring');
          }
        }
      } else if (now - clock.startedAt >= ACQUIRE_MS) {
        setRemaining(0);
        setPhase('failed');
      } else {
        setRemaining(Math.ceil((ACQUIRE_MS - (now - clock.startedAt)) / 1000));
        setPhase('acquiring');
      }
    };
    tick();
    const timer = setInterval(tick, 100);
    return () => clearInterval(timer);
  }, [running, side]);

  const done = phase === 'success';
  const failed = phase === 'failed';

  const retry = () => {
    timing.current = { startedAt: null, heldAt: null, invalidAt: null };
    latest.current = { left: null, right: null };
    imuReadings.current = { left: [], right: [] };
    setRemaining(HOLD_SECONDS);
    setPhase('waiting');
    setLifted(false);
    setAttempt((value) => value + 1);
  };

  return (
    <main className={styles.screen}>
      <StepHeader step={2} name="발 들기" fill={side === 'left'} />

      <h2 className={`${styles.title} ${revealClass(1)}`}>
        의자나 벽을 잡고 {foot}을 살짝 들어 주세요
      </h2>

      <div className={`${styles.character} ${revealClass(2)}`}>
        {/* 발을 들어 올리고 든 채로 멈춤 → 3초가 지나면 거꾸로 재생해 발을 내림 */}
        <Ieumi
          key={attempt}
          motion={motion}
          size={250}
          loop={false}
          paused={count < 2}
          onEnded={() => setLifted(true)}
          reverse={done}
          reverseRate={LOWER_RATE}
        />
      </div>

      <div className={`${styles.timer} ${revealClass(3)}`}>
        <CountdownRing
          key={`${attempt}-${phase === 'holding' || done ? 'hold' : phase === 'waiting' ? 'idle' : 'acquire'}`}
          seconds={HOLD_SECONDS}
          remaining={remaining}
          running={phase === 'holding' || phase === 'acquiring' || done}
          complete={failed}
        />
        <p className={styles.caption} aria-live="polite">
          {failed ? '측정하지 못했어요' : '초 남았어요'}
        </p>
      </div>

      <Button
        className={`${styles.next} ${revealClass(3)}`}
        disabled={!done && !failed}
        onClick={() => {
          if (failed) retry();
          else navigate(`${ROUTES.MY_WALK}?state=${nextState}`);
        }}
      >
        {failed ? '다시 측정' : nextLabel}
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

export default LiftView;
