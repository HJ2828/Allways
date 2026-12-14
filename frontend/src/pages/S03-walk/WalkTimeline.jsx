import HourlyActivityChart from '../../components/HourlyActivityChart.jsx';
import styles from './WalkTimeline.module.css';

export default function WalkTimeline({
  hourlyActivity,
  showCaption = true,
  title = '오늘 걸었던 순간',
}) {
  return (
    <div className={styles.timeline}>
      <p className={styles.title}>{title}</p>
      <HourlyActivityChart slots={hourlyActivity} />
      {showCaption && <p className={styles.caption}>1시간 단위 걷기 시간</p>}
    </div>
  );
}
