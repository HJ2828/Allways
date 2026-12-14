import { formatWeekdayShort } from './format.js';
import styles from './WeekRow.module.css';

// 이번 주 요일 줄 (Figma "요일 줄"). 걸은 날은 채운 원, 아직 안 걸은 날은 빈 원.
// 오늘은 요일 대신 "오늘"을 버건디로 씁니다.
// days: getWeekWalks()가 돌려준 최근 7일의 WeekDay (오늘 포함)
function WeekRow({ days, selectedDate, onSelect }) {
  return (
    <ol className={styles.row} aria-label="최근 7일 중 걸은 날">
      {days.map((day) => {
        const weekday = formatWeekdayShort(day.date);
        const interactive = Boolean(onSelect);
        const Day = interactive ? 'button' : 'div';
        return (
          <li
            key={day.date}
            className={styles.day}
            aria-label={`${day.isToday ? '오늘' : `${weekday}요일`}, ${
              day.walked ? '걸은 날' : '기록 없음'
            }`}
          >
            <Day
              className={styles.control}
              {...(interactive
                ? {
                    type: 'button',
                    disabled: !day.walked && !day.isToday,
                    onClick: () => onSelect(day.date),
                    'aria-pressed': selectedDate === day.date,
                    'aria-label': `${day.date}, ${day.isToday ? '오늘, ' : ''}${day.walked ? '걸음 기록 보기' : '기록 없음'}`,
                  }
                : {})}
            >
              <span
                className={
                  day.isToday ? `${styles.label} ${styles.today}` : styles.label
                }
                aria-hidden="true"
              >
                {day.isToday ? '오늘' : weekday}
              </span>
              <span
                className={
                  day.walked ? `${styles.dot} ${styles.walked}` : styles.dot
                }
                aria-hidden="true"
              />
            </Day>
          </li>
        );
      })}
    </ol>
  );
}

export default WeekRow;
