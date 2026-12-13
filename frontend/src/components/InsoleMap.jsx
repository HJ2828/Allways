import InsoleC4 from './InsoleC4.jsx';
import SensitivityHeatmap from './SensitivityHeatmap.jsx';
import { INSOLE_SENSORS } from './insoleStates.js';
import outlineLeft from '../assets/insole/outline-left.svg?raw';
import outlineRight from '../assets/insole/outline-right.svg?raw';
import styles from './InsoleMap.module.css';
import sensitivityLow from '../assets/calibration/sensitivity-low.png';
import sensitivityNormal from '../assets/calibration/sensitivity-normal.png';
import sensitivityHigh from '../assets/calibration/sensitivity-high.png';

const SENSITIVITY_IMAGE = {
  low: sensitivityLow,
  normal: sensitivityNormal,
  high: sensitivityHigh,
};

const FEET = [
  { side: 'left', label: '왼발' },
  { side: 'right', label: '오른발' },
];

// 발 윤곽 그림 (S-03 "발에 실린 힘"). 선 색은 tokens.css 변수로 칠하려고 currentColor로 바꿉니다.
const toCurrentColor = (svg) =>
  svg.replace(/stroke="#[0-9a-fA-F]{6}"/, 'stroke="currentColor"');
const OUTLINE = {
  left: toCurrentColor(outlineLeft),
  right: toCurrentColor(outlineRight),
};

// 센서 원의 위치 (Figma 82×132 그림 안의 좌표, px). 오른발은 왼발과 좌우 반대입니다.
const SENSOR_POSITION = {
  left: {
    forefootInner: { left: 43, top: 24 },
    forefootOuter: { left: 20, top: 41 },
    heel: { left: 32, top: 92 },
  },
  right: {
    forefootInner: { left: 20, top: 24 },
    forefootOuter: { left: 43, top: 41 },
    heel: { left: 32, top: 92 },
  },
};

const LEVELS = [1, 2, 3, 4, 5];

// 기기 센서용 작은 윤곽 그림의 좌표. 압력 지도와 별도로 관리합니다.
const STATUS_POSITION = {
  left: [
    { left: 70, top: 24 },
    { left: 30, top: 37 },
    { left: 47, top: 74 },
  ],
  right: [
    { left: 30, top: 24 },
    { left: 70, top: 37 },
    { left: 53, top: 74 },
  ],
};

// 강도 1~5만 받습니다. 값이 없거나 범위 밖이면 null(회색 원)로 둡니다.
function toLevel(value) {
  const n = Math.round(Number(value));
  return LEVELS.includes(n) ? n : null;
}

function PressureFoot({ side, label, values = {}, showLabel }) {
  return (
    <div className={styles.pressureColumn}>
      {showLabel && <span className={styles.pressureLabel}>{label}</span>}
      <div className={styles.pressureFoot}>
        <span
          className={styles.outline}
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: OUTLINE[side] }}
        />
        {INSOLE_SENSORS.map((sensor) => {
          const level = toLevel(values[sensor]);
          const pos = SENSOR_POSITION[side][sensor];
          return (
            <span
              key={sensor}
              className={styles.sensor}
              style={{
                left: pos.left,
                top: pos.top,
                background: level
                  ? `var(--color-pressure-${level})`
                  : 'var(--color-border-default)',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function describePressure(pressure) {
  const name = {
    forefootInner: '엄지 쪽 앞발',
    forefootOuter: '새끼발가락 쪽 앞발',
    heel: '뒤꿈치',
  };
  return FEET.map(({ side, label }) => {
    const parts = INSOLE_SENSORS.map((s) => {
      const level = toLevel(pressure[side]?.[s]);
      return `${name[s]} ${level ?? '-'}단계`;
    });
    return `${label}: ${parts.join(', ')}`;
  }).join('. ');
}

// 양발 인솔 그림 (Figma "Insole Map C-4")
// 두 가지 방식 중 하나로 씁니다.
// 1) state: 상태 그림 6가지 — 'walking' | 'standing' | 'forefoot' | 'heel' | 'outer' | 'none'
// 2) pressure: 발마다 센서 3곳의 눌림 강도(1~5) — S-03 "발에 실린 힘"
//    { left: { forefootInner, forefootOuter, heel }, right: { … } }
// showLabels: 발 이름(왼발·오른발) 표시 (기본 true)
// legend: pressure 방식에서 아래 "약함 ~ 강함" 색 안내 표시 (기본 true)
function InsoleMap({
  state = 'walking',
  pressure,
  sensorStatus,
  sensitivity,
  sensitivityValue,
  showLabels = true,
  legend = true,
  className,
}) {
  const extra = className ? ` ${className}` : '';

  if (Number.isFinite(sensitivityValue)) {
    return (
      <SensitivityHeatmap value={sensitivityValue} className={className} />
    );
  }

  if (Object.hasOwn(SENSITIVITY_IMAGE, sensitivity)) {
    return (
      <img
        className={className}
        src={SENSITIVITY_IMAGE[sensitivity]}
        width="256"
        height="237"
        alt="감도에 따른 반응 예시"
      />
    );
  }

  if (sensorStatus) {
    return (
      <div className={`${styles.statusFeet}${extra}`}>
        {FEET.map(({ side }) => (
          <div className={styles.statusFoot} key={side}>
            <span
              className={styles.statusOutline}
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: OUTLINE[side] }}
            />
            {INSOLE_SENSORS.map((sensor, index) => {
              const pos = STATUS_POSITION[side][index];
              const status = sensorStatus[side]?.[index] ?? 'normal';
              return (
                <span
                  key={sensor}
                  className={styles.statusMarker}
                  data-status={status}
                  style={{
                    left: `${pos.left}%`,
                    top: `${pos.top}%`,
                  }}
                >
                  {index + 1}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    );
  }

  if (pressure) {
    return (
      <div
        className={`${styles.pressure}${extra}`}
        role="img"
        aria-label={describePressure(pressure)}
      >
        <div className={styles.pressureFeet}>
          {FEET.map((foot) => (
            <PressureFoot
              key={foot.side}
              {...foot}
              values={pressure[foot.side]}
              showLabel={showLabels}
            />
          ))}
        </div>
        {legend && (
          <div className={styles.legend} aria-hidden="true">
            <span className={styles.legendText}>약함</span>
            {LEVELS.map((level) => (
              <span
                key={level}
                className={styles.legendSwatch}
                style={{ background: `var(--color-pressure-${level})` }}
              />
            ))}
            <span className={styles.legendText}>강함</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`${styles.card}${extra}`}>
      {FEET.map(({ side, label }) => (
        <div key={side} className={styles.column}>
          <InsoleC4 side={side} state={state} />
          {showLabels && <span className={styles.label}>{label}</span>}
        </div>
      ))}
    </div>
  );
}

export default InsoleMap;
