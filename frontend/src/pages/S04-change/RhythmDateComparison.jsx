import { useEffect, useRef, useState } from 'react';
import Button from '../../components/Button.jsx';
import { TimeWheel } from '../S08-summary/RhythmDial.jsx';
import { RhythmComparison } from './AnalysisCharts.jsx';
import leftFoot from '../../assets/jiwonmarch-design/s04/rhythm-foot-left.svg';
import rightFoot from '../../assets/jiwonmarch-design/s04/rhythm-foot-right.svg';
import {
  createRhythmBeats,
  getActiveRhythmBeat,
  RHYTHM_DURATION_SEC,
} from './rhythmPlayback.js';
import styles from './RhythmDateComparison.module.css';

const HOURS = Array.from({ length: 16 }, (_, i) => ({ fromHour: i + 6 }));
const seconds = (value) => (value == null ? '—' : `${value.toFixed(2)}초`);

function PlaybackIcon({ playing }) {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      {playing ? (
        <>
          <rect x="7" y="5" width="3" height="14" rx="1" />
          <rect x="14" y="5" width="3" height="14" rx="1" />
        </>
      ) : (
        <path
          d="M9 5.5 18 12 9 18.5Z"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export default function RhythmDateComparison({ before, after }) {
  const [hour, setHour] = useState(10);
  const [selectedDate, setSelectedDate] = useState(before.date);
  const [playingDate, setPlayingDate] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const elapsedRef = useRef(0);
  const days = [before, after];
  const playingDay = days.find((day) => day.date === playingDate);
  const playingSlot = playingDay?.rhythm?.find(
    (slot) => slot.fromHour === hour,
  );
  const leftSec = playingSlot?.leftSec;
  const rightSec = playingSlot?.rightSec;
  const beatIntervalSec = playingSlot?.beatIntervalSec;

  useEffect(() => {
    if (
      !playingDate ||
      !createRhythmBeats(leftSec, rightSec, beatIntervalSec).length
    )
      return;
    let frame;
    let start;
    const offset = elapsedRef.current;
    const tick = (timestamp) => {
      start ??= timestamp;
      const next = Math.min(
        RHYTHM_DURATION_SEC,
        offset + (timestamp - start) / 1000,
      );
      elapsedRef.current = next;
      setElapsed(next);
      if (next >= RHYTHM_DURATION_SEC) setPlayingDate(null);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const pauseWhenHidden = () => {
      if (document.hidden) setPlayingDate(null);
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', pauseWhenHidden);
    };
  }, [playingDate, hour, leftSec, rightSec, beatIntervalSec]);

  const selectHour = (next) => {
    if (next === hour) return;
    setPlayingDate(null);
    elapsedRef.current = 0;
    setElapsed(0);
    setHour(next);
  };
  const toggleDate = (date) => {
    if (playingDate === date) {
      setPlayingDate(null);
      return;
    }
    if (selectedDate !== date || elapsedRef.current >= RHYTHM_DURATION_SEC) {
      elapsedRef.current = 0;
      setElapsed(0);
    }
    setSelectedDate(date);
    setPlayingDate(date);
  };

  return (
    <>
      <section className={styles.comparison} aria-label="걸음의 리듬 비교">
        <h4>걸음의 리듬 비교</h4>
        <p className={styles.description}>
          시간을 선택해 걸음의 박자를 느껴보세요.
        </p>
        <TimeWheel
          slots={HOURS}
          selectedHour={hour}
          onSelect={selectHour}
          className={styles.wheel}
        />
        <div className={styles.dates}>
          {days.map((day, index) => {
            const slot = day.rhythm?.find((item) => item.fromHour === hour);
            const beats = createRhythmBeats(
              slot?.leftSec,
              slot?.rightSec,
              slot?.beatIntervalSec,
            );
            const selected = selectedDate === day.date;
            const playing = playingDate === day.date;
            const active =
              selected && playing ? getActiveRhythmBeat(beats, elapsed) : -1;
            return (
              <Button
                key={day.date}
                variant="ghost"
                className={styles.dateCard}
                disabled={!beats.length}
                aria-pressed={playing}
                aria-label={`${day.name} ${hour}시부터 ${hour + 1}시 ${playing ? '일시 정지' : '리듬 재생'}`}
                onClick={() => toggleDate(day.date)}
                data-selected={selected}
                data-series={index}
                data-playing={playing}
              >
                <strong className={styles.date}>{day.name}</strong>
                <span className={styles.status}>
                  {selected ? '선택된 기록' : '선택하여 재생'}
                </span>
                <span className={styles.feet}>
                  {[
                    ['left', leftFoot, '왼발', slot?.leftSec],
                    ['right', rightFoot, '오른발', slot?.rightSec],
                  ].map(([side, asset, label, value]) => (
                    <span key={side} className={styles.footColumn}>
                      <span
                        className={styles.foot}
                        data-lit={beats[active]?.side === side}
                      >
                        <img src={asset} alt="" />
                        <span
                          className={styles.footColor}
                          style={{ maskImage: `url("${asset}")` }}
                          aria-hidden="true"
                        />
                      </span>
                      <span className={styles.footLabel}>{label}</span>
                      <strong className={styles.value}>{seconds(value)}</strong>
                      <span className={styles.beatLine} aria-hidden="true">
                        {beats.map((beat, i) =>
                          beat.side === side ? (
                            <i
                              key={i}
                              style={{
                                left: `${(beat.at / RHYTHM_DURATION_SEC) * 100}%`,
                              }}
                              data-passed={
                                selected &&
                                (elapsed > 0 || playing) &&
                                beat.at <= elapsed
                              }
                              data-active={i === active}
                            />
                          ) : null,
                        )}
                      </span>
                    </span>
                  ))}
                </span>
                <span className={styles.interval}>
                  박자 간격{' '}
                  {beats.length
                    ? seconds(
                        slot.beatIntervalSec ?? slot.leftSec + slot.rightSec,
                      )
                    : '—'}
                </span>
                <span className={styles.playButton} aria-hidden="true">
                  <PlaybackIcon playing={playing} />
                  {playing ? '일시 정지' : '재생'}
                </span>
              </Button>
            );
          })}
        </div>
        <div className={styles.timeScale}>
          <span>0초</span>
          <span>동일한 6초 기준</span>
          <span>6초</span>
        </div>
      </section>
      <RhythmComparison
        before={before}
        after={after}
        selectedHour={hour}
        onSelect={selectHour}
      />
    </>
  );
}
