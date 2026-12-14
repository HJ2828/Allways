import { useState } from 'react';
import styles from './AnalysisPage.module.css';

const number = (value) => (value == null ? '—' : value.toLocaleString('ko-KR'));
const sec = (value) => (value == null ? '—' : `${value.toFixed(2)}초`);

export function ActivityComparison({ before, after, isMock }) {
  const [selected, setSelected] = useState(16);
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(null);
  const hour = hovered ?? focused ?? selected;
  const days = [before, after];
  const values = days.map((day) =>
    day.hourlyActivity?.find((slot) => slot.fromHour === hour),
  );
  const maxMinutes = Math.max(
    25.5,
    ...days.flatMap((day) =>
      (day.hourlyActivity ?? []).map((slot) => slot.walkMinutes),
    ),
  );
  const label = `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00`;
  return (
    <div className={styles.activity}>
      {isMock && <p className={styles.example}>예시 데이터</p>}
      <div
        className={styles.activityPlot}
        role="group"
        aria-label="시간대별 걷기 시간"
      >
        {Array.from({ length: 24 }, (_, fromHour) => {
          const slots = days.map((day) =>
            day.hourlyActivity?.find((slot) => slot.fromHour === fromHour),
          );
          return (
            <button
              key={fromHour}
              type="button"
              className={styles.activityHour}
              data-active={hour === fromHour}
              aria-pressed={selected === fromHour}
              aria-label={`${fromHour}시부터 ${fromHour + 1}시, ${before.name} ${number(slots[0]?.walkMinutes)}분 ${number(slots[0]?.steps)}걸음, ${after.name} ${number(slots[1]?.walkMinutes)}분 ${number(slots[1]?.steps)}걸음`}
              onMouseEnter={() => setHovered(fromHour)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setFocused(fromHour)}
              onBlur={() => setFocused(null)}
              onClick={() => setSelected(fromHour)}
            >
              <span className={styles.activityTop}>
                <i
                  data-empty={!slots[0]?.walkMinutes}
                  data-missing={slots[0]?.walkMinutes == null}
                  style={{
                    height: `${((slots[0]?.walkMinutes ?? 0) / maxMinutes) * 100}%`,
                  }}
                />
              </span>
              <span />
              <span className={styles.activityBottom}>
                <i
                  data-empty={!slots[1]?.walkMinutes}
                  data-missing={slots[1]?.walkMinutes == null}
                  style={{
                    height: `${((slots[1]?.walkMinutes ?? 0) / maxMinutes) * 100}%`,
                  }}
                />
              </span>
            </button>
          );
        })}
        <div className={styles.activityAxis} aria-hidden="true">
          <span>00</span>
          <span>06</span>
          <span>12</span>
          <span>18</span>
          <span>24</span>
        </div>
      </div>
      <div className={styles.dataTable} aria-live="polite" aria-atomic="true">
        <div>
          <strong>{label}</strong>
          <span>시간(분)</span>
          <span>걸음 수</span>
        </div>
        {[before, after].map((day, i) => (
          <div key={day.date} data-series={i}>
            <span className={styles.legendDay}>{day.name}</span>
            <strong>
              {number(values[i]?.walkMinutes)}
              {values[i]?.walkMinutes != null && '분'}
            </strong>
            <strong>
              {number(values[i]?.steps)}
              {values[i] && '걸음'}
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RhythmComparison({ before, after, selectedHour, onSelect }) {
  const [hovered, setHovered] = useState(null);
  const hour = hovered ?? selectedHour;
  const values = [before, after].map((day) =>
    day.rhythm?.find((slot) => slot.fromHour === hour),
  );
  const label = `${String(hour).padStart(2, '0')}:00–${String(hour + 1).padStart(2, '0')}:00`;
  return (
    <>
      <h4 className={styles.rhythmTitle}>시간대별 기록</h4>
      <div className={styles.legend}>
        {[before, after].map((day, i) => (
          <span key={day.date} data-series={i} className={styles.legendDay}>
            {day.name}
          </span>
        ))}
      </div>
      <div className={styles.rhythmHeading}>
        <strong>왼발</strong>
        <span>시간대</span>
        <strong>오른발</strong>
      </div>
      <div className={styles.rhythmScale} aria-hidden="true">
        <div>
          <span>1.0</span>
          <span>0.5</span>
          <span>0</span>
        </div>
        <span />
        <div>
          <span>0</span>
          <span>0.5</span>
          <span>1.0</span>
        </div>
      </div>
      <div className={styles.rhythmRows}>
        <div className={styles.rhythmGrid} aria-hidden="true">
          <div>
            <i />
            <i />
            <i />
          </div>
          <span />
          <div>
            <i />
            <i />
            <i />
          </div>
        </div>
        {Array.from({ length: 16 }, (_, i) => {
          const fromHour = i + 6;
          const slots = [before, after].map((day) =>
            day.rhythm?.find((slot) => slot.fromHour === fromHour),
          );
          return (
            <button
              key={fromHour}
              type="button"
              className={styles.rhythmRow}
              aria-pressed={selectedHour === fromHour}
              aria-label={`${fromHour}시부터 ${fromHour + 1}시, ${before.name} 왼발 ${sec(slots[0]?.leftSec)}, 오른발 ${sec(slots[0]?.rightSec)}, ${after.name} 왼발 ${sec(slots[1]?.leftSec)}, 오른발 ${sec(slots[1]?.rightSec)}`}
              data-active={hour === fromHour}
              onMouseEnter={() => setHovered(fromHour)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(fromHour)}
              onBlur={() => setHovered(null)}
              onClick={() => onSelect(fromHour)}
            >
              <span className={styles.leftRhythm}>
                {slots.map((slot, j) => (
                  <i
                    key={j}
                    data-series={j}
                    style={{ width: `${(slot?.leftSec ?? 0) * 100}%` }}
                  />
                ))}
              </span>
              <span>
                {String(fromHour).padStart(2, '0')}–
                {String(fromHour + 1).padStart(2, '0')}
              </span>
              <span className={styles.rightRhythm}>
                {slots.map((slot, j) => (
                  <i
                    key={j}
                    data-series={j}
                    style={{ width: `${(slot?.rightSec ?? 0) * 100}%` }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <p className={styles.unit}>단위: 초</p>
      <div className={styles.dataTable} aria-live="polite">
        <div>
          <strong>{label}</strong>
          <span data-series="0">{before.name}</span>
          <span data-series="1">{after.name}</span>
        </div>
        {['leftSec', 'rightSec'].map((foot, i) => (
          <div key={foot}>
            <span>{i === 0 ? '왼발' : '오른발'}</span>
            <strong data-series="0">{sec(values[0]?.[foot])}</strong>
            <strong data-series="1">{sec(values[1]?.[foot])}</strong>
          </div>
        ))}
      </div>
      <p>막대가 길수록 발을 디딘 시간이 길어요.</p>
    </>
  );
}
