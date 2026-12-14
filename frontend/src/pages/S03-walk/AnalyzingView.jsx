import focusAura from '../../assets/walk/activity-aura-focus.svg';
import StateHero from './StateHero.jsx';
import WalkTimeline from './WalkTimeline.jsx';
import ProgressRing from './ProgressRing.jsx';
import { formatDateWithWeekday, formatNumber } from './format.js';
import styles from './StateView.module.css';

// 분석 중 (state=analyzing, Figma "S-03-CS01 · 오늘의 걸음")
// 양발 유효 걸음이 다 모이기 전: 진행도와 발별 걸음 수를 보여줍니다.
// data: { today: WalkRecord, analysis: AnalysisProgress }
function AnalyzingView({ data }) {
  const { today, analysis } = data;
  const { leftSteps, rightSteps, requiredSteps } = analysis;
  const percent = Math.round(
    ((Math.min(leftSteps, requiredSteps) +
      Math.min(rightSteps, requiredSteps)) /
      (requiredSteps * 2)) *
      100,
  );

  return (
    <main className={styles.content}>
      <p className={styles.date}>{formatDateWithWeekday(today.date)}</p>

      <StateHero
        motion="loading"
        aura={focusAura}
        title="걸음을 읽고 있어요"
        description="평소처럼 편하게 걸어 주세요."
      />

      <div className={styles.activity}>
        <p className={styles.activitySummary}>
          {today.walkMinutes}분 동안 {formatNumber(today.steps)}걸음 걸었어요.
        </p>
        <WalkTimeline hourlyActivity={today.hourlyActivity} />
      </div>

      <ProgressRing percent={percent} label="분석 준비 중">
        <span className={styles.ringPercent} aria-hidden="true">
          {percent}%
        </span>
        <span className={styles.ringLabel} aria-hidden="true">
          분석 준비 중
        </span>
      </ProgressRing>

      <div className={styles.feet}>
        <p>
          왼발 {leftSteps}/{requiredSteps}
        </p>
        <p>
          오른발 {rightSteps}/{requiredSteps}
        </p>
      </div>

      <p className={styles.note}>
        양발 각각 유효 {requiredSteps}걸음이 모이면
        <br />
        보행 지표를 보여드릴게요.
      </p>
    </main>
  );
}

export default AnalyzingView;
