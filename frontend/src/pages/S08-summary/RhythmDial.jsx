import { useEffect, useRef, useState } from 'react';
import Button from '../../components/Button.jsx';
import leftFoot from '../../assets/jiwonmarch-design/s08/rhythm-left-foot.svg';
import rightFoot from '../../assets/jiwonmarch-design/s08/rhythm-right-foot.svg';
import styles from './RhythmDial.module.css';

const hourLabel = (hour) =>
  `${String(hour).padStart(2, '0')}–${String(hour + 1).padStart(2, '0')}`;

export function TimeWheel({ slots, selectedHour, onSelect, className = '' }) {
  const wheel = useRef(null);
  const drag = useRef(null);
  const skipClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  const index = slots.findIndex((slot) => slot.fromHour === selectedHour);
  const selectIndex = (next) =>
    onSelect(slots[Math.max(0, Math.min(slots.length - 1, next))].fromHour);

  useEffect(() => {
    const element = wheel.current;
    const height = element.firstElementChild.offsetHeight;
    if (Math.round(element.scrollTop / height) !== index) {
      element.scrollTop = index * height;
    }
  }, [index]);

  return (
    <div className={`${styles.wheelFrame} ${className}`}>
      <div
        ref={wheel}
        className={styles.wheel}
        data-dragging={dragging}
        role="spinbutton"
        tabIndex={0}
        aria-label="걸음의 리듬 시간대"
        aria-valuemin={slots[0].fromHour}
        aria-valuemax={slots.at(-1).fromHour}
        aria-valuenow={selectedHour}
        aria-valuetext={`${selectedHour}시부터 ${selectedHour + 1}시`}
        onScroll={(event) => {
          const element = event.currentTarget;
          selectIndex(
            Math.round(
              element.scrollTop / element.firstElementChild.offsetHeight,
            ),
          );
        }}
        onKeyDown={(event) => {
          const next = {
            ArrowUp: index - 1,
            ArrowDown: index + 1,
            Home: 0,
            End: slots.length - 1,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          selectIndex(next);
        }}
        onPointerDown={(event) => {
          skipClick.current = false;
          if (event.pointerType === 'touch' || event.button !== 0) return;
          drag.current = {
            y: event.clientY,
            top: event.currentTarget.scrollTop,
            moved: false,
          };
          setDragging(true);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const distance = event.clientY - drag.current.y;
          if (Math.abs(distance) > 4) drag.current.moved = true;
          if (drag.current.moved)
            event.currentTarget.scrollTop = drag.current.top - distance;
        }}
        onPointerUp={(event) => {
          const current = drag.current;
          drag.current = null;
          setDragging(false);
          if (!current) return;
          event.currentTarget.releasePointerCapture(event.pointerId);
          if (current.moved) {
            skipClick.current = true;
            const element = event.currentTarget;
            const height = element.firstElementChild.offsetHeight;
            element.scrollTop = Math.round(element.scrollTop / height) * height;
          }
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
          skipClick.current = true;
        }}
        onClick={(event) => {
          if (skipClick.current) return;
          const element = event.currentTarget;
          const height = element.firstElementChild.offsetHeight;
          selectIndex(
            index +
              Math.round(
                (event.clientY -
                  element.getBoundingClientRect().top -
                  element.clientHeight / 2) /
                  height,
              ),
          );
        }}
      >
        {slots.map((slot, position) => (
          <div
            key={slot.fromHour}
            className={styles.hour}
            data-distance={Math.min(2, Math.abs(position - index))}
            aria-hidden="true"
          >
            {hourLabel(slot.fromHour)}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function RhythmDial({ slots, selectedHour, onSelect }) {
  const [playing, setPlaying] = useState(false);
  const [activeFoot, setActiveFoot] = useState(null);
  const slot = slots.find((item) => item.fromHour === selectedHour) ?? slots[0];

  useEffect(() => {
    if (!playing) return;
    let timer;
    const playFoot = (side) => {
      setActiveFoot(side);
      timer = window.setTimeout(
        () => playFoot(side === 'left' ? 'right' : 'left'),
        (side === 'left' ? slot.leftSec : slot.rightSec) * 1000,
      );
    };
    playFoot('left');
    const pauseWhenHidden = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener('visibilitychange', pauseWhenHidden);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', pauseWhenHidden);
    };
  }, [playing, slot.fromHour, slot.leftSec, slot.rightSec]);

  return (
    <section
      className={styles.panel}
      aria-label="시간대별 걸음의 리듬"
      data-playing={playing}
    >
      <h3>걸음의 리듬</h3>
      <p className={styles.description}>발을 디딘 시간만큼 색이 켜져요.</p>
      <div className={styles.visual}>
        {[
          ['left', leftFoot, '왼발', slot.leftSec],
          ['right', rightFoot, '오른발', slot.rightSec],
        ].map(([side, asset, label, seconds]) => (
          <div
            key={side}
            className={styles.footColumn}
            data-side={side}
            data-lit={playing && activeFoot === side}
          >
            <span className={styles.foot}>
              <img src={asset} alt="" width="57" height="156" />
              <span
                className={styles.footColor}
                style={{ maskImage: `url("${asset}")` }}
                aria-hidden="true"
              />
            </span>
            <span className={styles.footLabel}>{label}</span>
            <strong className={styles.seconds}>{seconds.toFixed(2)}초</strong>
          </div>
        ))}
        <div className={styles.center}>
          <TimeWheel
            slots={slots}
            selectedHour={slot.fromHour}
            onSelect={onSelect}
          />
          <p className={styles.hint}>시간대를 선택하세요</p>
        </div>
      </div>
      <div className={styles.actions}>
        <Button
          variant="ghost"
          size="medium"
          className={styles.playButton}
          aria-pressed={playing}
          onClick={() => setPlaying(!playing)}
        >
          <svg
            className={styles.playIcon}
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
          <span>{playing ? '걸음 리듬 일시 정지' : '걸음 리듬 재생'}</span>
        </Button>
      </div>
    </section>
  );
}
