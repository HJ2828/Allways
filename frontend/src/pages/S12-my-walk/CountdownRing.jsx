import { useId } from 'react';
import styles from './CountdownRing.module.css';

// 남은 시간 원형 타이머 (Figma 프로토타입 S-12-2 "남은 시간" 100×100 + 부드러운 빛 124×116)
// seconds: 전체 시간(초) / remaining: 지금 보여 줄 숫자
// running: true가 되면 원이 seconds 동안 부드럽게 줄어듭니다.
function CountdownRing({ seconds, remaining, running, complete = false }) {
  // url(#…)에 쓸 수 있게 글자·숫자만 남김
  const gradientId = `ring${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div className={styles.timer}>
      <span className={styles.glow} aria-hidden="true" />
      <svg className={styles.ring} viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient
            id={gradientId}
            x1="0"
            y1="0"
            x2="71.4286"
            y2="71.4286"
            gradientUnits="userSpaceOnUse"
          >
            <stop style={{ stopColor: 'var(--color-timer-ring-start)' }} />
            <stop
              offset="0.55"
              style={{ stopColor: 'var(--color-timer-ring-mid)' }}
            />
            <stop
              offset="1"
              style={{ stopColor: 'var(--color-timer-ring-end)' }}
            />
          </linearGradient>
        </defs>
        <circle className={styles.track} cx="50" cy="50" r="47.5" />
        <circle
          className={`${styles.left} ${running ? styles.running : ''}`}
          style={{
            animationDuration: `${seconds}s`,
            stroke: `url(#${gradientId})`,
            strokeDashoffset: complete ? 100 : undefined,
          }}
          cx="50"
          cy="50"
          r="47.5"
          pathLength="100"
        />
      </svg>
      <span className={styles.number} aria-live="polite">
        {remaining}
      </span>
    </div>
  );
}

export default CountdownRing;
