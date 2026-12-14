import { Fragment, useEffect, useId, useRef, useState } from 'react';
import BottomSheet from '../../components/BottomSheet.jsx';
import Button from '../../components/Button.jsx';
import {
  toggleAnalysisDate,
  isAnalysisDateDisabled,
} from './analysisSelection.js';
import styles from './AnalysisPage.module.css';

export default function AnalysisDateDialog({
  days,
  dates,
  onClose,
  onConfirm,
}) {
  const [selected, setSelected] = useState(dates);
  const monthLabel = (day) => Number(day.date.slice(5, 7)) + '월';
  const titleId = useId();
  const contentRef = useRef(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      contentRef.current
        ?.querySelector('button:not(:disabled)')
        ?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <BottomSheet open slideIn onClose={onClose} labelledBy={titleId}>
      <div
        ref={contentRef}
        className={styles.dialog}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const items = [
            ...event.currentTarget.querySelectorAll('button:not(:disabled)'),
          ];
          const first = items[0],
            last = items.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          }
          if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <h2 id={titleId}>비교할 날짜를 2가지 선택해주세요.</h2>
        <div className={styles.dateList} role="group" aria-labelledby={titleId}>
          {days.map((day, index) => {
            const checked = selected.includes(day.date);
            return (
              <Fragment key={day.date}>
                {(index === 0 ||
                  day.date.slice(0, 7) !==
                    days[index - 1].date.slice(0, 7)) && (
                  <p>{monthLabel(day)}</p>
                )}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  className={styles.dateOption}
                  disabled={isAnalysisDateDisabled(selected, day.date)}
                  onClick={() =>
                    setSelected((current) =>
                      toggleAnalysisDate(current, day.date),
                    )
                  }
                >
                  <span>
                    <strong>{day.label}</strong>
                    <small>
                      {day.steps.toLocaleString('ko-KR')}걸음
                      {day.walkMinutes != null &&
                        ' · ' + day.walkMinutes + '분'}
                    </small>
                  </span>
                  <span className={styles.check} aria-hidden="true" />
                </button>
              </Fragment>
            );
          })}
        </div>
        <Button
          disabled={selected.length !== 2}
          onClick={() => onConfirm([...selected].sort())}
        >
          비교하기
        </Button>
      </div>
    </BottomSheet>
  );
}
