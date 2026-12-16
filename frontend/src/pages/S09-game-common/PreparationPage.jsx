import { useNavigate, useSearchParams } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import Card from '../../components/Card.jsx';
import Button from '../../components/Button.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import check from '../../assets/game/prep-check.svg';
import feet from '../../assets/game/prep-feet.svg';
import arrows from '../../assets/game/prep-lift-arrows.svg';
import spot from '../../assets/game/prep-spot.svg';
import { usePreparation } from './usePreparation.js';
import { RULES, getBeat } from './preparationMachine.js';
import { enableBeatCue } from './beatCue.js';
import styles from './PreparationPage.module.css';

const destinations = {
  drum: ROUTES.GAME_DRUM,
  fishing: ROUTES.GAME_FISHING,
  cycling: ROUTES.GAME_CYCLING,
};
const steps = {
  1: {
    title: '두 발을 살짝 들어 주세요',
    subtitle: '바닥에서 조금만 띄우면 돼요',
    motion: 'tiptoe',
    guide: '3초 동안 들고 있기',
    hint: '의자를 손으로 잡아도 괜찮아요',
  },
  2: {
    title: '발을 살짝 들었다가 쿵!',
    subtitle: '앉은 자세 기준을 맞추고 있어요',
    motion: 'alternate-lift',
    guide: '발을 들었다가 쿵',
    hint: '왼발, 오른발 아무 쪽이나 괜찮아요',
  },
  3: {
    title: '원이 커질 때 쿵!',
    subtitle: '박자에 맞춰 밟아 주세요',
    motion: 'right-lower-relift',
    guide: '박자에 맞춰 쿵',
    hint: '소리와 진동으로도 알려 드려요',
  },
};

export default function PreparationPage({ screenState }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const game = Object.hasOwn(destinations, params.get('game'))
    ? params.get('game')
    : 'drum';
  const go = (state) =>
    navigate(`${ROUTES.GAME}?state=${state}&game=${game}`, { replace: true });
  const greeting = screenState === 'greeting';
  const step = Number(screenState.match(/posture-([123])/)?.[1] ?? 1);
  return (
    <div className={styles.viewport}>
      <HeroGradient variant="morning-light">
        <AppBar title="게임" />
        {greeting ? (
          <>
            <main className={styles.greeting}>
              <h1>안녕하세요! 오늘도 함께해요</h1>
              <div className={styles.greetCharacter}>
                <Ieumi className={styles.character} motion="greet" size={294} />
              </div>
              <Card className={styles.checklist}>
                {[
                  '의자에 앉았어요',
                  '바퀴 없는 의자예요',
                  '두 발이 바닥에 닿아요',
                ].map((text) => (
                  <p className={styles.checkRow} key={text}>
                    <span className={styles.check}>
                      <img src={check} alt="" />
                    </span>
                    {text}
                  </p>
                ))}
              </Card>
            </main>
            <BottomActions>
              <Button
                onClick={() => {
                  enableBeatCue();
                  go('posture-1');
                }}
              >
                준비됐어요
              </Button>
              <Button
                variant="ghost"
                size="medium"
                onClick={() => navigate(destinations[game])}
              >
                건너뛰기
              </Button>
            </BottomActions>
          </>
        ) : (
          <Measurement
            key={screenState}
            step={step}
            onSuccess={() =>
              step < 3
                ? go(`posture-${step + 1}`)
                : navigate(destinations[game])
            }
          />
        )}
      </HeroGradient>
    </div>
  );
}

function Measurement({ step, onSuccess }) {
  const data = steps[step];
  const state = usePreparation(step, onSuccess);
  const beat = getBeat(state.elapsed);
  const remaining = Math.max(
    1,
    Math.ceil((RULES.hold - state.holdElapsed) / 1000),
  );
  return (
    <main
      className={`${styles.measurement} ${step === 3 ? styles.rhythm : ''}`}
    >
      <h1>{data.title}</h1>
      <p className={styles.subtitle}>
        {data.subtitle}
        {step === 1
          ? ''
          : ` (${Math.min(state.count + 1, RULES.repetitions)}/${RULES.repetitions})`}
      </p>
      <div className={styles.measurementVisual}>
        <div className={styles.mascot}>
          {step === 2 && <img className={styles.spot} src={spot} alt="" />}
          <Ieumi
            className={styles.character}
            motion={data.motion}
            size={step === 3 ? 280 : 294}
          />
        </div>
        <div className={styles.feedback}>
          {step === 1 ? (
            <>
              <img className={styles.arrows} src={arrows} alt="" />
              <div
                className={styles.countdown}
                role="timer"
                aria-label={`${remaining}초 남음`}
              >
                <svg viewBox="0 0 80 80" aria-hidden="true">
                  <circle className={styles.track} cx="40" cy="40" r="34" />
                  {state.holdElapsed > 0 && (
                    <circle
                      className={styles.progress}
                      cx="40"
                      cy="40"
                      r="34"
                      pathLength="1"
                      strokeDasharray={`${Math.min(state.holdElapsed / RULES.hold, 1)} 1`}
                    />
                  )}
                </svg>
                <strong>{remaining}</strong>
              </div>
            </>
          ) : (
            <>
              {step === 3 && (
                <div
                  className={styles.beat}
                  data-growing={beat.growing}
                  data-ready={beat.canHit}
                  aria-label={beat.canHit ? '지금 밟아 주세요' : '박자 대기'}
                >
                  <span
                    style={{
                      width: `calc((var(--prep-beat-size) - var(--prep-beat-border) * 2) * ${beat.scale})`,
                      height: `calc((var(--prep-beat-size) - var(--prep-beat-border) * 2) * ${beat.scale})`,
                    }}
                  />
                </div>
              )}
              <div
                className={styles.dots}
                role="progressbar"
                aria-label="완료 횟수"
                aria-valuemin={0}
                aria-valuemax={3}
                aria-valuenow={state.count}
              >
                {[0, 1, 2].map((index) => (
                  <span key={index} data-complete={index < state.count} />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <Card className={styles.guide}>
        <img src={feet} alt="" />
        <div role="status">
          <h2>{data.guide}</h2>
          <p>{data.hint}</p>
        </div>
      </Card>
    </main>
  );
}
