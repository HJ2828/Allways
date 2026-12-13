import { formatWeekdayShort } from './format.js';
import styles from './WeekRow.module.css';

// 이번 주 요일 줄 (Figma "요일 줄"). 걸은 날은 채운 원, 아직 안 걸은 날은 빈 원.
// 오늘은 요일 대신 "오늘"을 버건디로 씁니다.
// days: getWeekWalks()가 돌려준 최근 7일의 WeekDay (오늘 포함)
function WeekRow({ days }) {
  return (
    <ol className={styles.row} aria-label="최근 7일 중 걸은 날">
      {days.map((day) => {
        const weekday = formatWeekdayShort(day.date);
        return (
          <li
            key={day.date}
            className={styles.day}
            aria-label={`${day.isToday ? '오늘' : `${weekday}요일`}, ${
              day.walked ? '걸은 날' : '기록 없음'
            }`}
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
          </li>
        );
      })}
    </ol>
  );
}

export default WeekRow;
