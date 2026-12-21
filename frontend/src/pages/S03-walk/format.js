// S-03 화면에서 쓰는 날짜·숫자 표시 함수

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

// 'YYYY-MM-DD' → 그 지역 날짜의 Date (UTC로 바뀌어 하루 밀리지 않도록 직접 나눕니다)
function parseDate(dateString) {
  const [y, m, d] = dateString.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// '2026-12-03' → '12월 3일'
export function formatMonthDay(dateString) {
  const date = parseDate(dateString);
  return `${date.getMonth() + 1}월 ${date.getDate()}일`;
}

// '2026-12-03' → '12월 3일 · 목요일'
export function formatDateWithWeekday(dateString) {
  const date = parseDate(dateString);
  return `${formatMonthDay(dateString)} · ${WEEKDAY[date.getDay()]}요일`;
}

// '2026-12-03' → '목'
export function formatWeekdayShort(dateString) {
  return WEEKDAY[parseDate(dateString).getDay()];
}

// 4532 → '4,532'
export function formatNumber(value) {
  return value.toLocaleString('ko-KR');
}

export function getHeelStrikeRatio(percent) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
  const tenths = Math.round(percent * 10);
  return {
    heel: tenths / 10,
    other: (1000 - tenths) / 10,
    majority: tenths > 500,
  };
}

// 마지막 기록 시각 → '방금 전' / '5분 전' / '3시간 전' / '2일 전'
export function formatTimeAgo(isoString, now = Date.now()) {
  const minutes = Math.floor((now - new Date(isoString).getTime()) / 60000);
  if (!(minutes >= 1)) return '방금 전';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}
