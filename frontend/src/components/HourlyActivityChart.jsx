import { useEffect, useId, useRef, useState } from 'react';
import styles from './HourlyActivityChart.module.css';
import tooltipTail from '../assets/jiwonmarch-design/s08/rhythm-tooltip-tail.svg';

const timeRange = (hour) =>
  `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00`;

const minutesLabel = (minutes) =>
  minutes == null
    ? '—'
    : minutes.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + '분';

// 홈의 오늘·과거 날짜와 AI 리포트가 함께 쓰는 시간대별 그래프.
export default function HourlyActivityChart({ slots, variant = 'home' }) {
  const chartRef = useRef(null);
  const tooltipRef = useRef(null);
  const tooltipId = useId();
  const [active, setActive] = useState(null);
  const [placement, setPlacement] = useState({ left: 0, arrow: 0 });
  const max = Math.max(...slots.map((slot) => slot.walkMinutes), 1);
  const slot = slots.find((item) => item.fromHour === active);

  useEffect(() => {
    if (!slot || !chartRef.current || !tooltipRef.current) return;
    const position = () => {
      const width = chartRef.current.clientWidth;
      const bubbleWidth = tooltipRef.current.offsetWidth;
      const point = ((slot.fromHour + 0.5) / 24) * width;
      const left = Math.max(
        0,
        Math.min(point - bubbleWidth / 2, width - bubbleWidth),
      );
      setPlacement({ left, arrow: point - left });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(chartRef.current);
    return () => observer.disconnect();
  }, [slot]);

  return (
    <div
      className={`${styles.chart} ${variant === 'report' ? styles.report : ''}`}
    >
      <div
        ref={chartRef}
        className={styles.plot}
        onMouseLeave={() => setActive(null)}
        role="group"
        aria-label="1시간 단위 걷기 기록"
      >
        <div className={styles.bars}>
          {slots.map((item) => (
            <button
              key={item.fromHour}
              type="button"
              className={styles.hour}
              data-active={item.fromHour === active}
              aria-label={`${timeRange(item.fromHour)}, ${minutesLabel(item.walkMinutes)}, ${item.steps.toLocaleString('ko-KR')}걸음`}
              aria-describedby={
                item.fromHour === active ? tooltipId : undefined
              }
              onMouseEnter={() => setActive(item.fromHour)}
              onFocus={() => setActive(item.fromHour)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(item.fromHour)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setActive(null);
              }}
            >
              <span
                className={styles.bar}
                data-empty={!item.walkMinutes}
                style={{ '--bar-ratio': item.walkMinutes / max }}
              />
            </button>
          ))}
        </div>
        {slot && (
          <div
            ref={tooltipRef}
            className={styles.tooltip}
            role="tooltip"
            id={tooltipId}
            style={{
              left: placement.left,
              '--arrow-left': `${placement.arrow}px`,
            }}
          >
            <strong className={styles.range}>{timeRange(slot.fromHour)}</strong>
            <p>
              <span>걷기 시간</span>
              <strong>{minutesLabel(slot.walkMinutes)}</strong>
            </p>
            <p>
              <span>걸음 수</span>
              <strong>{slot.steps.toLocaleString('ko-KR')}걸음</strong>
            </p>
            <img className={styles.tail} src={tooltipTail} alt="" />
          </div>
        )}
      </div>
      <div className={styles.labels} aria-hidden="true">
        {['00', '06', '12', '18', '24'].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
    </div>
  );
}
