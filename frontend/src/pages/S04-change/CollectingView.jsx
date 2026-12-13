import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import MetricStatusList from './MetricStatusList.jsx';
import styles from './ChangePage.module.css';
import FillTrack from './FillTrack.jsx';

// S-04e-2 걸음 모으는 중: 좌우 걸음이 비교할 만큼 모이기 전
function FootBar({ label, steps, requiredSteps, tone }) {
  const percent = Math.min(100, Math.round((steps / requiredSteps) * 100));
  return (
    <div className={styles.footBarRow}>
      <span className={styles.footLabel}>{label}</span>
      <FillTrack
        percent={percent}
        fillClassName={styles[tone]}
        role="progressbar"
        aria-label={`${label} 모은 걸음`}
        aria-valuemin={0}
        aria-valuemax={requiredSteps}
        aria-valuenow={steps}
      />
      <span className={styles.footSteps}>{steps}걸음</span>
    </div>
  );
}

function CollectingView({ data }) {
  const { leftSteps, rightSteps, requiredSteps } = data.progress;
  const remaining = Math.max(
    0,
    requiredSteps - Math.min(leftSteps, rightSteps),
  );

  return (
    <>
      <div className={styles.hero}>
        <Ieumi motion="loading" size={120} />
        <h2 className={styles.heroTitle}>오늘 걸음을 모으고 있어요</h2>
        <p className={styles.heroCopy}>
          좌우 각 {requiredSteps}걸음이 모이면 {data.compareDay} 걸음과 비교해
          드려요.
        </p>
      </div>

      <Card className={styles.collectCard}>
        <h3 className={styles.cardTitle}>오늘 모은 걸음</h3>
        <FootBar
          label="왼발"
          steps={leftSteps}
          requiredSteps={requiredSteps}
          tone="left"
        />
        <FootBar
          label="오른발"
          steps={rightSteps}
          requiredSteps={requiredSteps}
          tone="right"
        />
        <p className={styles.caption}>앞으로 약 {remaining}걸음</p>
      </Card>

      <MetricStatusList metrics={data.metrics} />
    </>
  );
}

export default CollectingView;
