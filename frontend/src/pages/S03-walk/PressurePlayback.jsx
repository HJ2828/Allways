import { useEffect, useId, useState } from 'react';
import { getPressureDemo } from '../../api/pressureDemo.js';
import InsoleMap from '../../components/InsoleMap.jsx';
import Button from '../../components/Button.jsx';
import styles from './PressurePlayback.module.css';

// 공통 InsoleMap의 82×132 압력 지도에서 센서 원의 중심 좌표.
const centers = {
  left: [
    [42, 102],
    [30, 51],
    [53, 34],
  ],
  right: [
    [42, 102],
    [53, 51],
    [30, 34],
  ],
};
const phases = ['뒤꿈치', '바깥쪽 앞발', '안쪽 앞발'];

function pressureCenter(weights, positions) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return null;
  return [0, 1].map(
    (axis) =>
      weights.reduce((sum, weight, i) => sum + weight * positions[i][axis], 0) /
      total,
  );
}

function footAt(side, time, overview, { frames, stanceMs }) {
  const progress =
    Math.min(1, overview ? 0.78 : time / stanceMs) * (frames.length - 1);
  const index = Math.min(Math.floor(progress), frames.length - 2);
  const weights = frames[index].map(
    (v, j) => v + (frames[index + 1][j] - v) * (progress - index),
  );
  const positions = centers[side];
  const dot = pressureCenter(weights, positions);
  const trail = frames
    .slice(0, overview ? frames.length : index + 1)
    .map((frame) => pressureCenter(frame, positions))
    .filter(Boolean);
  if (dot && !overview) trail.push(dot);
  const [heel, forefootOuter, forefootInner] = weights.map((v) =>
    Math.max(1, Math.ceil(v)),
  );
  return {
    dot,
    trail: trail.join(' '),
    pressure: { heel, forefootOuter, forefootInner },
    phase: overview
      ? '한 걸음의 경로'
      : dot
        ? phases[weights.indexOf(Math.max(...weights))]
        : '발이 들렸어요',
  };
}

export default function PressurePlayback({ initialTimeMs = 0, liveFeet, paused, onTogglePause }) {
  const isLive = Boolean(liveFeet);
  const [demo, setDemo] = useState(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'overview'
      : 'play',
  );
  const [time, setTime] = useState(initialTimeMs);
  const sliderId = useId();

  useEffect(() => {
    if (isLive) return;
    let active = true;
    getPressureDemo()
      .then((data) => {
        if (active) setDemo(data);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setMode(media.matches ? 'overview' : 'pause');
    media.addEventListener('change', update);
    return () => {
      active = false;
      media.removeEventListener('change', update);
    };
  }, [isLive]);

  useEffect(() => {
    if (isLive || !demo || mode !== 'play') return;
    let previous = performance.now();
    const resetClock = () => {
      previous = performance.now();
    };
    document.addEventListener('visibilitychange', resetClock);
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = now - previous;
      previous = now;
      if (!document.hidden) setTime((value) => (value + delta) % demo.cycleMs);
    }, 40);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resetClock);
    };
  }, [demo, mode, isLive]);

  if (!demo && !liveFeet)
    return (
      <p role="status">
        {failed ? '시연을 불러오지 못했어요.' : '시연을 준비하고 있어요.'}
      </p>
    );
  const overview = !liveFeet && mode === 'overview';
  const left = liveFeet?.left ?? footAt('left', time, overview, demo);
  const right = liveFeet?.right ?? footAt(
    'right',
    (time + demo.cycleMs / 2) % demo.cycleMs,
    overview,
    demo,
  );
  const elapsed = liveFeet ? '실시간' : (time / 1000).toFixed(1) + ' / ' + demo.cycleMs / 1000 + '초';
  return (
    <div className={styles.panel}>
      <div className={styles.board}>
        <div className={styles.row}>
          <b>왼발</b>
          <b>오른발</b>
        </div>
        <div className={styles.maps}>
          <InsoleMap
            pressure={{ left: liveFeet ? left.levels : left.pressure, right: liveFeet ? right.levels : right.pressure }}
            showLabels={false}
            legend={false}
          />
          <div className={styles.overlay} aria-hidden="true">
            {[left, right].map((foot, i) => (
              <svg key={i} viewBox="0 0 82 132">
                <polyline
                  points={Array.isArray(foot.trail) ? foot.trail.map((point) => point.join(',')).join(' ') : foot.trail}
                  fill="none"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                />
                {foot.dot && (
                  <circle
                    cx={foot.dot[0]}
                    cy={foot.dot[1]}
                    r="3.4"
                    strokeWidth="1.8"
                  />
                )}
              </svg>
            ))}
          </div>
        </div>
        <div className={styles.row}>
          <span>{left.phase}</span>
          <span>{right.phase}</span>
        </div>
      </div>
      <div className={styles.key}>
        <i /> 힘의 중심 <b /> 지나온 경로
      </div>
      <div className={styles.key}>
        약함 <span className={styles.scale} /> 강함
      </div>
      <div className={styles.controls}>
        <label htmlFor={sliderId}>걸음 재생</label>
        <span>{overview ? '전체 경로' : elapsed}</span>
        <input
          id={sliderId}
          type="range"
          min={0}
          max={demo?.cycleMs ?? 5000}
          step={10}
          value={liveFeet ? (paused ? 0 : 5000) : Math.round(time / 10) * 10}
          disabled={Boolean(liveFeet)}
          aria-valuetext={overview ? '전체 경로' : elapsed}
          onChange={(event) => {
            if (!liveFeet) {
              setMode('pause');
              setTime(event.target.valueAsNumber);
            }
          }}
        />
      </div>
      <Button
        size="medium"
        onClick={() => liveFeet ? onTogglePause() : setMode(mode === 'play' ? 'pause' : 'play')}
      >
        {liveFeet ? (paused ? '재생' : '일시 정지') : mode === 'play' ? '일시 정지' : '재생'}
      </Button>
    </div>
  );
}
