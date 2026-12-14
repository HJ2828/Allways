import daylightArc from '../../assets/jiwonmarch-design/s08/daylight-arc.svg?raw';
import HourlyActivityChart from '../../components/HourlyActivityChart.jsx';
import { useInView } from './useInView.js';
import styles from './SummaryPage.module.css';

const PERIODS = [
  { label: '아침', from: 6, to: 12 },
  { label: '낮', from: 12, to: 18 },
  { label: '저녁', from: 18, to: 24 },
];

export default function SummaryTimeline({ hourlyActivity }) {
  const [timelineRef, visible] = useInView(0.35);
  const periods = PERIODS.map((period) => ({
    ...period,
    minutes: hourlyActivity
      .filter(
        (slot) => slot.fromHour >= period.from && slot.fromHour < period.to,
      )
      .reduce((sum, slot) => sum + slot.walkMinutes, 0),
  }));

  return (
    <section
      ref={timelineRef}
      className={`${styles.timelineSection} ${visible ? styles.timelineVisible : ''}`}
    >
      <h2>오늘 걸었던 순간</h2>
      <div className={styles.daylight}>
        <div
          className={styles.daylightGraphic}
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: daylightArc }}
        />
        <div className={styles.periods}>
          {periods.map((period) => (
            <div key={period.label}>
              <span>{period.label}</span>
              <strong>{Math.round(period.minutes)}분</strong>
            </div>
          ))}
        </div>
      </div>
      <div className={styles.hourlyChart}>
        <HourlyActivityChart slots={hourlyActivity} variant="report" />
      </div>
    </section>
  );
}
