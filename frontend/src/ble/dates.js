import { RETENTION_DAYS } from './config.js';

// 날짜는 서울 기준 'YYYY-MM-DD' 입니다. 자정이 지나면 새 날짜 파일로 나뉩니다.
const seoul = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const seoulDate = (ms) => seoul.format(new Date(ms));

// 보관 기간이 지난 날짜의 경계: 이 날짜보다 이전(<)은 지웁니다. 오늘 포함 RETENTION_DAYS일을 남깁니다.
export function cutoffDate(nowMs, days = RETENTION_DAYS) {
  return seoulDate(nowMs - (days - 1) * 86400000);
}
