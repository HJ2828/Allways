import { useEffect, useState } from 'react';
import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import mapCard from '../../assets/cycling/map-card.svg';
import mapDeco from '../../assets/cycling/map-deco.svg';
import styles from './TravelMap.module.css';

// 지도 위 멈추는 곳의 가운데 (지도 카드 안 px, Figma S-09-C-01) — 출발 · 강변 · 꽃길 · 바다 · 도착
const POINTS = [
  [53, 360],
  [103, 270],
  [213, 240],
  [253, 140],
  [153, 70],
];
// 한 단계(체크 또는 한 칸 이동)에 걸리는 시간
const CHECK_MS = 450;
const MOVE_MS = 800;

// CS-01 자전거 여행 지도 (Figma S-09-C-01)
// 이음이가 출발부터 지금 가는 쉼터까지 한 칸씩 걸어가고, 지나온 곳은 붉게 채워지며 체크됩니다.
// stops: 멈추는 곳 5곳 / stamped: 받은 도장 / target: 지금 가는 곳 번호
// complete: 도장을 다 받았는지 / onStart(): 아래 버튼
function TravelMap({ stops, stamped, target, complete, onStart }) {
  // t: 0 출발에 서 있음 → 1 출발 체크 → 2 강변으로 이동 → 3 강변 체크 → … → 2×target 목적지 도착
  const [t, setT] = useState(0);
  const lastT = complete ? 2 * target + 1 : 2 * target;

  useEffect(() => {
    if (t >= lastT) return undefined;
    // 짝수 → 홀수: 체크, 홀수 → 짝수: 다음 곳으로 이동
    const delay = t === 0 ? 500 : t % 2 === 0 ? CHECK_MS : MOVE_MS;
    const timer = setTimeout(() => setT((value) => value + 1), delay);
    return () => clearTimeout(timer);
  }, [t, lastT]);

  const at = Math.min(Math.floor(t / 2), target);
  const isChecked = (index) =>
    t >= 2 * index + 1 && (index < target || complete);
  const isDrawn = (index) => t >= 2 * (index + 1); // index → index+1 선
  const [ieumiX, ieumiY] = POINTS[at];
  const stampCount = stamped.length;
  const totalStamps = stops.filter((stop) => stop.stampName).length;

  return (
    <HeroGradient variant="morning-light">
      <AppBar title="게임" />
      <main className={styles.content}>
        <h1 className={styles.title}>자전거 여행 지도</h1>
        <p className={styles.description}>
          도장 {stampCount} / {totalStamps} · 쉼터마다 풍경이 바뀌어요
        </p>

        <div className={styles.map}>
          <img className={styles.mapCard} src={mapCard} alt="" />
          <img className={styles.mapDeco} src={mapDeco} alt="" />

          <svg
            className={styles.routes}
            viewBox="0 0 326 420"
            aria-hidden="true"
          >
            <polyline
              className={styles.routeAll}
              points={POINTS.map((point) => point.join(',')).join(' ')}
            />
            {POINTS.slice(0, -1).map(([x1, y1], index) => {
              const [x2, y2] = POINTS[index + 1];
              return (
                <line
                  key={index}
                  className={
                    isDrawn(index)
                      ? `${styles.routeDone} ${styles.drawn}`
                      : styles.routeDone
                  }
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  pathLength="1"
                />
              );
            })}
          </svg>

          <ol className={styles.stops}>
            {stops.map((stop, index) => {
              const [x, y] = POINTS[index];
              const checked = isChecked(index);
              return (
                <li
                  key={stop.id}
                  className={
                    checked ? `${styles.stop} ${styles.checked}` : styles.stop
                  }
                  style={{ left: x - 16, top: y - 16 }}
                >
                  <svg
                    className={styles.marker}
                    width="32"
                    height="32"
                    viewBox="0 0 32 32"
                    aria-hidden="true"
                  >
                    <circle
                      className={styles.markerCircle}
                      cx="16"
                      cy="16"
                      r="14.5"
                    />
                    <path
                      className={styles.check}
                      d="M10.5 16.5L14.2 20L21.5 12"
                      pathLength="1"
                    />
                  </svg>
                  <span className={styles.stopName}>
                    {stop.name}
                    {checked && (
                      <span className={styles.srOnly}> (지나옴)</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>

          <div
            className={styles.ieumi}
            style={{ left: ieumiX - 44, top: ieumiY - 73 }}
            aria-hidden="true"
          >
            <Ieumi motion="walking" size={91} />
          </div>
        </div>
      </main>

      <BottomActions>
        <Button onClick={onStart}>
          {complete ? '계속 달리기' : `${stops[target].name}로 출발`}
        </Button>
      </BottomActions>
    </HeroGradient>
  );
}

export default TravelMap;
