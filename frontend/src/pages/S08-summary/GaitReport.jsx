import { useId, useState } from 'react';
import Card from '../../components/Card.jsx';
import heel from '../../assets/jiwonmarch-design/s08/report-heel.svg';
import LandingAngles from '../S03-walk/LandingAngles.jsx';
import RhythmDial from './RhythmDial.jsx';
import styles from './GaitReport.module.css';

const formatHour = (hour) => String(hour).padStart(2, '0') + ':00';

function RhythmChart({ slots, selectedHour, onSelect }) {
  const [selected, setSelected] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(null);
  const activeHour = hovered ?? focused ?? selected;
  const tooltipId = useId();

  return (
    <div className={styles.rhythm}>
      <div className={styles.chartHeading} aria-hidden="true">
        <strong>왼발</strong>
        <span>시간대</span>
        <strong>오른발</strong>
      </div>
      <div className={styles.scaleLabels} aria-hidden="true">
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
      <div className={styles.rows}>
        <div className={styles.grid} aria-hidden="true">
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
        {slots.map((slot) => {
          const active = activeHour === slot.fromHour;
          const label = `${formatHour(slot.fromHour)}–${formatHour(slot.fromHour + 1)}`;
          return (
            <div
              key={slot.fromHour}
              className={styles.slot}
              data-active={active}
              onMouseEnter={() => setHovered(slot.fromHour)}
              onMouseLeave={() => setHovered(null)}
            >
              <button
                type="button"
                className={styles.rhythmButton}
                aria-label={`${label}, 왼발 ${slot.leftSec.toFixed(2)}초, 오른발 ${slot.rightSec.toFixed(2)}초`}
                aria-describedby={active ? tooltipId : undefined}
                aria-pressed={selectedHour === slot.fromHour}
                onFocus={() => setFocused(slot.fromHour)}
                onBlur={() => setFocused(null)}
                onClick={() => {
                  setSelected(
                    selected === slot.fromHour ? null : slot.fromHour,
                  );
                  onSelect(slot.fromHour);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setSelected(null);
                    setFocused(null);
                    setHovered(null);
                  }
                }}
              >
                <span className={styles.leftTrack}>
                  <span style={{ width: `${slot.leftSec * 100}%` }} />
                </span>
                <span className={styles.timeLabel} aria-hidden="true">
                  {String(slot.fromHour).padStart(2, '0')}–
                  {String(slot.fromHour + 1).padStart(2, '0')}
                </span>
                <span className={styles.rightTrack}>
                  <span style={{ width: `${slot.rightSec * 100}%` }} />
                </span>
              </button>
              {active && (
                <div className={styles.tooltip} role="tooltip" id={tooltipId}>
                  <div className={styles.tooltipHeading}>
                    <strong>{label}</strong>
                  </div>
                  <p>
                    <span>왼발</span>
                    <strong>{slot.leftSec.toFixed(2)}초</strong>
                  </p>
                  <p>
                    <span>오른발</span>
                    <strong>{slot.rightSec.toFixed(2)}초</strong>
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className={styles.unit}>단위: 초</p>
    </div>
  );
}

export default function GaitReport({ record, rhythm }) {
  const { heelStrikePercent, landingAngle } = record;
  const [rhythmHour, setRhythmHour] = useState(10);
  return (
    <div className={styles.sections}>
      <section aria-labelledby="gait-title">
        <h2 id="gait-title">나의 걸음걸이</h2>
        <Card className={styles.card}>
          <div className={styles.heel}>
            <img src={heel} alt="" />
            <div>
              <h3>뒤꿈치부터 닿는 걸음이 많아요</h3>
              <div className={styles.ratio} aria-hidden="true">
                <span style={{ width: `${heelStrikePercent}%` }} />
              </div>
              <p>
                뒤꿈치 {heelStrikePercent}% · 그 외 {100 - heelStrikePercent}%
              </p>
            </div>
          </div>
          <hr />
          <RhythmDial
            slots={rhythm}
            selectedHour={rhythmHour}
            onSelect={setRhythmHour}
          />
          <h3>시간대별 기록</h3>
          <p>막대가 길수록 발을 디딘 시간이 길어요.</p>
          <RhythmChart
            slots={rhythm}
            selectedHour={rhythmHour}
            onSelect={setRhythmHour}
          />
        </Card>
      </section>
      <section aria-labelledby="angle-title">
        <h2 id="angle-title">두 발의 착지 각도</h2>
        <Card className={styles.card}>
          <p>발이 바닥에 닿는 순간의 각도예요.</p>
          <div className={styles.animatedAngles}>
            <LandingAngles
              leftDeg={landingAngle.leftDeg}
              rightDeg={landingAngle.rightDeg}
            />
          </div>
          <div className={styles.difference}>
            <span>좌우 각도 차이</span>
            <strong>
              {Math.abs(landingAngle.leftDeg - landingAngle.rightDeg).toFixed(
                1,
              )}
              °
            </strong>
          </div>
          <p className={styles.note}>
            센서로 추정한 실험 지표예요. 건강 상태를 판단하는 용도로 사용하지
            않아요.
          </p>
        </Card>
      </section>
      <p className={styles.note}>이 기록만으로 건강 상태를 판단하지 않아요.</p>
    </div>
  );
}
