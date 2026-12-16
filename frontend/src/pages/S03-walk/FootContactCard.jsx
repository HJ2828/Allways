import Card from '../../components/Card.jsx';
import InsoleC4 from '../../components/InsoleC4.jsx';
import { useInView } from './useInView.js';
import styles from './FootContactCard.module.css';

const FEET = [
  { side: 'left', label: '왼발' },
  { side: 'right', label: '오른발' },
];

function sensorSpotStyle(value) {
  const strength = Math.min(1, Math.max(0, (value ?? 0) / 4095));
  return {
    background: `radial-gradient(circle, color-mix(in srgb, var(--color-pressure-1) ${(100 - strength * 100).toFixed(1)}%, var(--color-pressure-5)) 0%, transparent 72%)`,
    transform: `translate(-50%, -50%) scale(${(0.8 + strength * 0.6).toFixed(2)})`,
  };
}

// 지금 발이 닿는 모습 (Figma "지금 발이 닿는 모습 · 시연")
// footContact: { left, right } 발이 땅에 닿아 있으면 true
// 닿은 발: 초록 바탕 원 + 서 있는 깔창, 들린 발: 회색 바탕 원 + 닿지 않은 깔창
function FootContactCard({ footContact, pressure, sensorValues, live = false, imuOnly = false }) {
  const [feetRef, inView] = useInView(0.5, '0px 0px -150px 0px');
  return (
    <Card className={live ? `${styles.card} ${styles.live}` : styles.card}>
      {!live && <h3 className={styles.title}>지금 발이 닿는 모습</h3>}
      <div ref={feetRef} className={styles.feet}>
        {FEET.map(({ side, label }) => {
          const touching = Boolean(footContact[side]);
          return (
            <div key={side} className={styles.foot}>
              <div
                className={`${styles.picture} ${side === 'left' && touching && inView ? styles.leftContact : ''}`}
              >
                <span
                  className={
                    touching
                      ? `${styles.circle} ${styles.touching}`
                      : styles.circle
                  }
                />
                <InsoleC4 side={side} state={live ? 'none' : touching ? 'standing' : 'none'} className={styles.insole} />
                {live && touching && pressure?.[side] && (
                  <span className={`${styles.sensorOverlay} ${side === 'right' ? styles.rightOverlay : ''}`} aria-hidden="true">
                    {['forefootInner', 'forefootOuter', 'heel'].map((part) => (
                      pressure[side][part] > 0 && (
                        <span key={part} className={`${styles.sensorSpot} ${styles[part]}`}
                          style={sensorSpotStyle(sensorValues?.[side]?.[part])} />
                      )
                    ))}
                  </span>
                )}
              </div>
              <p className={styles.name}>{label}</p>
              <p
                className={
                  touching ? `${styles.state} ${styles.stateOn}` : styles.state
                }
              >
                {touching ? '땅에 닿음' : '들려 있음'}
              </p>
            </div>
          );
        })}
      </div>
      <p className={styles.note}>
        {imuOnly
          ? '라이트 버전은 발이 닿았는지만 보여드려요.'
          : live
            ? '발이 닿는 부분을 표시하고 있어요.'
          : '발이 닿으면 해당 인솔을 강조해요.'}
      </p>
      {!live && <p className={styles.small}>실제 센서 연동 전</p>}
    </Card>
  );
}

export default FootContactCard;
