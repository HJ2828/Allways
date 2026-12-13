import daylightArc from '../../assets/jiwonmarch-design/s08/daylight-arc.svg?raw';
import { useInView } from './useInView.js';
import styles from './SummaryPage.module.css';

const PERIODS = [
  { label: '아침', minutes: 12 },
  { label: '낮', minutes: 12 },
  { label: '저녁', minutes: 18 },
];

function SummaryTimeline({ minutesByTwoHours }) {
  const [timelineRef, visible] = useInView(0.35);

  const max = Math.max(...minutesByTwoHours, 1);
  const ariaDescription = minutesByTwoHours
    .map((minutes, index) =>
      minutes ? `${index * 2}시부터 ${minutes}분` : null,
    )
    .filter(Boolean)
    .join(', ');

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
          {PERIODS.map((period) => (
            <div key={period.label}>
              <span>{period.label}</span>
              <strong>{period.minutes}분</strong>
            </div>
          ))}
        </div>
      </div>

      <div
        className={`${styles.bars} ${visible ? styles.barsVisible : ''}`}
        role="img"
        aria-label={`2시간 단위 걷기 시간. ${ariaDescription}`}
      >
        {minutesByTwoHours.map((minutes, index) => (
          <span
            key={`${index}-${minutes}`}
            className={`${styles.bar} ${minutes === 0 ? styles.emptyBar : ''}`}
            style={{
              '--bar-ratio': minutes / max,
              '--bar-delay': `${900 + index * 50}ms`,
            }}
          />
        ))}
      </div>
      <p className={styles.timelineCaption}>2시간 단위 걷기 시간 · 시연 예시</p>
    </section>
  );
}

export default SummaryTimeline;
