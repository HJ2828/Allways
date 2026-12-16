import { useEffect, useRef, useState } from 'react';
import rod from '../../assets/fishing/rod.svg';
import rodBite from '../../assets/fishing/rod-bite.svg';
import rodReel from '../../assets/fishing/rod-reel.svg';
import castArc from '../../assets/fishing/cast-arc.svg';
import horseMackerel from '../../assets/fishing/fish-horse-mackerel.svg';
import mackerel from '../../assets/fishing/fish-mackerel.svg';
import rockfish from '../../assets/fishing/fish-rockfish.svg';
import shadowFish from '../../assets/fishing/fish-tuna-silhouette.svg';
import FootGuide from './FootGuide.jsx';
import SeaScene from './SeaScene.jsx';
import TodaySea from './TodaySea.jsx';
import { useFootPartHold } from './useFootPartHold.js';
import { REEL_IDLE_LIMIT_MS } from './holdClock.js';
import styles from './SeaGame.module.css';

// 던지는 연출 길이(ms). SeaGame.module.css의 던지기 애니메이션 시간과 맞춥니다.
const THROW_MS = 1400;

// 단계별 설정. 문구는 Figma 프레임 그대로, 이음이 모션은 Figma 프로토타입 메모 그대로.
const PHASES = {
  // FS-01 오늘의 바다
  'today-sea': { sky: 'warm', motion: 'look-around', part: null },
  // FS-02 던지기 (프로토타입: 20 까치발 서기)
  cast: {
    sky: 'day',
    motion: 'tiptoe',
    part: 'forefoot',
    title: '앞꿈치로 꾹!',
    description: '앞꿈치를 2초 누르면 낚싯대를 던져요',
  },
  // FS-03 기다리기 (04 주위 살펴보기)
  waiting: {
    sky: 'day',
    motion: 'look-around',
    part: 'forefoot',
    title: '앞꿈치로 릴 감기',
    description: '누르고 있으면 미끼가 천천히 움직여요',
  },
  // FS-04 입질 (05 놀라기)
  bite: {
    sky: 'day',
    motion: 'surprised',
    part: 'heel',
    title: '뒤꿈치로 꾹!',
    description: '뒤꿈치를 2초 눌러 챔질해요',
    brandTitle: true,
  },
  // FS-05 끌어올리기 (18 오른발 든 상태에서 내렸다 다시 올리기)
  reel: {
    sky: 'day',
    motion: 'right-lower-relift',
    part: 'heel',
    title: '조금만 더!',
    description: '뒤꿈치로 계속 꾹',
    brandTitle: true,
  },
};

const formatSeconds = (ms) => `${(ms / 1000).toFixed(1).replace(/\.0$/, '')}초`;

// FS-01 ~ FS-05 바다 화면 하나
// 단계(phase)가 바뀌어도 이 컴포넌트는 그대로 남아 있어서, 배경·배·이음이·낚싯대·물고기·발 안내 카드가
// 새로 그려지지 않고 이어집니다. 바뀌는 부분은 서서히 바뀝니다.
// phase: 'today-sea' | 'cast' | 'waiting' | 'bite' | 'reel'
// game: getFishingGame() 값 / foundFishIds: 지금 도감
// onPhaseDone(phase): 한 단계를 마쳤을 때 (부모가 다음 단계로 넘김) / onStop(): 왼쪽 위 "그만하기"
// onCollection(): 오늘의 바다 오른쪽 위 "도감 보기"
function SeaGame({
  phase,
  game,
  foundFishIds,
  onPhaseDone,
  onFishLost,
  onStop,
  onCollection,
}) {
  const config = PHASES[phase];
  const [thrown, setThrown] = useState(false);
  const onDoneRef = useRef(onPhaseDone);
  useEffect(() => {
    onDoneRef.current = onPhaseDone;
  });
  const finish = (done) => onDoneRef.current?.(done);

  // 기다리기는 누르고 있는지만 봅니다. 입질은 시간이 지나면 옵니다.
  const holdDuration =
    phase === 'reel'
      ? game.reelHoldMs
      : phase === 'cast' || phase === 'bite'
        ? game.holdMs
        : Infinity;
  const { holding, elapsed, remaining, progress, press } = useFootPartHold({
    part: config.part,
    duration: holdDuration,
    resetKey: phase,
    idleLimit: phase === 'reel' ? REEL_IDLE_LIMIT_MS : Infinity,
    onExpire: onFishLost,
    onComplete: () => {
      if (phase === 'cast') setThrown(true);
      else finish(phase);
    },
  });

  // 던지기: 휘두르는 연출이 끝나면 기다리기로
  useEffect(() => {
    if (!thrown || phase !== 'cast') return undefined;
    const timer = setTimeout(() => finish('cast'), THROW_MS);
    return () => clearTimeout(timer);
  }, [thrown, phase]);

  // 기다리기: 정해진 시간이 지나면 입질
  useEffect(() => {
    if (phase !== 'waiting') return undefined;
    const timer = setTimeout(() => finish('waiting'), game.biteDelayMs);
    return () => clearTimeout(timer);
  }, [phase, game.biteDelayMs]);

  // 입질: 폰이면 짧게 진동 (Figma 메모 "찌 흔들림 + 진동")
  useEffect(() => {
    if (phase === 'bite') navigator.vibrate?.([120, 80, 120]);
  }, [phase]);

  const playing = phase !== 'today-sea';
  // 던지기 전(오늘의 바다·던지기 준비)에는 막대만, 던진 뒤에는 줄과 찌까지 보임
  const rodReady = phase === 'cast' && !thrown;
  const rodThrowing = phase === 'cast' && thrown;
  const pull = rodReady ? progress : 0;

  const waterClass = [
    styles.water,
    styles[`phase-${phase}`],
    playing && styles.playing,
    rodReady && styles.rodReady,
    rodThrowing && styles.rodThrowing,
    holding && styles.holding,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <SeaScene
      sky={config.sky}
      motion={config.motion}
      showBucket={playing}
      bucketLabel={game.bucketLabel}
      onStop={onStop}
      onCollection={phase === 'today-sea' ? onCollection : undefined}
    >
      <div
        className={waterClass}
        style={{
          '--pull': pull,
          '--progress': phase === 'reel' ? progress : 0,
        }}
        aria-hidden="true"
      >
        {/* 주변 물고기: 던지기부터 계속 같은 자리에서 헤엄침 */}
        <img className={styles.horseMackerel} src={horseMackerel} alt="" />
        <img className={styles.mackerel} src={mackerel} alt="" />
        {/* 볼락: 기다리기에서만 지나감 (Figma S-09F-03) */}
        <img className={styles.rockfish} src={rockfish} alt="" />

        {/* 낚싯대: 세 그림(기본·입질·끌어올리기)의 막대 위치가 같아서 겹쳐 두고 서서히 바꿈 */}
        <div className={styles.rod}>
          <img
            className={
              phase === 'bite' || phase === 'reel'
                ? `${styles.rodLayer} ${styles.rodBase} ${styles.off}`
                : `${styles.rodLayer} ${styles.rodBase}`
            }
            src={rod}
            alt=""
          />
          <img
            className={
              phase === 'bite'
                ? styles.rodLayer
                : `${styles.rodLayer} ${styles.off}`
            }
            src={rodBite}
            alt=""
          />
          <img
            className={
              phase === 'reel'
                ? styles.rodLayer
                : `${styles.rodLayer} ${styles.off}`
            }
            src={rodReel}
            alt=""
          />
        </div>
        <img className={styles.arc} src={castArc} alt="" />
        <span className={styles.splash} />

        {/* 걸릴 물고기 그림자: 기다리기부터 나타나 단계마다 자리를 옮김.
            무엇이 걸렸는지 모르게 항상 같은 반투명 그림자 (Figma S-09F-03~05) */}
        <img className={styles.shadow} src={shadowFish} alt="" />
        <span className={styles.alert}>!</span>
      </div>

      {phase === 'today-sea' && (
        <TodaySea
          fish={game.fish}
          foundFishIds={foundFishIds}
          onCast={() => finish('today-sea')}
        />
      )}

      {phase === 'waiting' && (
        <p className={styles.waitingPill} role="status">
          물고기가 다가오는 중…
        </p>
      )}

      {phase === 'bite' && (
        <p className={styles.bitePill} role="alert">
          입질이 왔어요!
        </p>
      )}

      {phase === 'reel' && (
        <section className={styles.tug} aria-label="무엇이 걸렸을까?">
          <div className={styles.tugHeader}>
            <h2 className={styles.tugTitle}>무엇이 걸렸을까?</h2>
            <span className={styles.tugStrong}>힘이 세요!</span>
          </div>
          <div
            className={styles.track}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={holdDuration}
            aria-valuenow={Math.round(elapsed)}
          >
            <div
              className={styles.fill}
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <p className={styles.tugCaption}>
            남은 시간 {formatSeconds(remaining)}
            <br />
            뒤꿈치를 누르면 시간이 줄지 않아요
          </p>
        </section>
      )}

      {/* 발 안내 카드: 던지기~끌어올리기 동안 그대로 남아 글자만 바뀜 */}
      {playing && (
        <FootGuide
          part={config.part}
          title={config.title}
          description={config.description}
          brandTitle={config.brandTitle}
          press={press}
          holding={holding && !rodThrowing}
        />
      )}
    </SeaScene>
  );
}

export default SeaGame;
