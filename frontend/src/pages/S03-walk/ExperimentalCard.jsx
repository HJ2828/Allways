import { useEffect, useRef, useState } from 'react';
import PressurePlayback from './PressurePlayback.jsx';
import LandingAngles from './LandingAngles.jsx';
import styles from './ExperimentalCard.module.css';

const formatDegree = (deg) => `${deg.toFixed(1)}°`;

// 실험 지표 펼친 모습 (state=experimental, Figma "S-03a · 실험 지표 펼침" > "S-03-E experimental · expanded")
// 머리줄을 누르면 접힙니다 (onCollapse).
// 내려 읽는 동안 머리줄("실험 지표 · 접기 ⌃")은 화면 맨 위에 떠 있어서, 다시 올라가지 않고도 접을 수 있습니다.
// landingAngle: LandingAngle
function ExperimentalCard({ landingAngle, onCollapse }) {
  const { leftDeg, rightDeg } = landingAngle;
  const difference = Math.abs(rightDeg - leftDeg);
  const cardRef = useRef(null);
  const sentinelRef = useRef(null);

  // 머리줄이 화면 맨 위에 붙었는지 (붙으면 그림자로 떠 있는 상자처럼 보임)
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined')
      return undefined;
    const observer = new IntersectionObserver(([entry]) =>
      setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0),
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // 떠 있는 머리줄로 접으면, 접힌 카드가 화면 맨 위에 보이도록 카드 자리로 먼저 옮깁니다.
  const collapse = () => {
    const card = cardRef.current;
    if (card) {
      const top = card.getBoundingClientRect().top;
      if (top < 0) window.scrollTo({ top: window.scrollY + top - 16 });
    }
    onCollapse();
  };

  return (
    <section ref={cardRef} className={styles.card} aria-label="실험 지표">
      <span ref={sentinelRef} className={styles.sentinel} aria-hidden="true" />
      <button
        type="button"
        className={`${styles.head} ${stuck ? styles.stuck : ''}`}
        aria-expanded="true"
        onClick={collapse}
      >
        <span className={styles.title}>실험 지표</span>
        <span className={styles.tag}>접기</span>
        <span className={styles.chevron} aria-hidden="true">
          ›
        </span>
      </button>

      <div className={styles.body}>
        <hr className={styles.divider} />

        <h3 className={styles.metricTitle}>발에 실린 힘의 이동</h3>
        <p className={styles.metricNote}>
          발을 디딜 때 힘이 이동하는 경로예요.
        </p>
        <PressurePlayback />
        <p className={styles.footnote}>센서 3점 기반 근사값</p>

        <hr className={styles.divider} />

        <h3 className={styles.metricTitle}>두 발의 착지 각도</h3>
        <p className={styles.metricNote}>발이 바닥에 닿는 순간의 각도예요.</p>
        <LandingAngles leftDeg={leftDeg} rightDeg={rightDeg} />
        <div className={styles.difference}>
          <span className={styles.differenceLabel}>좌우 각도 차이</span>
          <span className={styles.differenceValue}>
            {formatDegree(difference)}
          </span>
        </div>
        <p className={styles.footnote}>
          센서로 추정한 실험 지표예요. 건강 상태를 판단하는 용도로 사용하지
          않아요.
        </p>
      </div>
    </section>
  );
}

export default ExperimentalCard;
