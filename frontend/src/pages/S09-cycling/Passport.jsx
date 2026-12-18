import AppBar from '../../components/AppBar.jsx';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import styles from './Passport.module.css';

// 도장 하나가 찍히는 간격, 첫 도장까지
const STAMP_START_MS = 400;
const STAMP_GAP_MS = 550;
// 도장을 다 찍은 뒤 아래 줄이 하나씩 뜨는 간격
const LINE_GAP_MS = 300;

// CS-07 오늘의 자전거 여행 · 도장 수첩 (Figma S-09-C-07)
// 받은 도장이 하나씩 쾅쾅 찍히고 → 다음 목표 → 페달 수·달린 구간·지난번 비교 → 버튼이 차례로 뜹니다.
// stampStops: 도장 받는 쉼터 3곳 / stamped: 받은 도장 / nextStopId: 다음 목표
// todayPedals, route('강변 → 꽃길'), morePedals(지난번보다 더 밟은 수, 0 이하이면 숨김)
// onContinue(): 계속 달리기 / onMap(): 지도 보기
function Passport({
  stampStops,
  stamped,
  nextStopId,
  todayPedals,
  route,
  morePedals,
  onContinue,
  onMap,
}) {
  const stampedStops = stampStops.filter((stop) => stamped.includes(stop.id));
  const stampsDoneMs =
    STAMP_START_MS + stampedStops.length * STAMP_GAP_MS + 200;
  const lineDelay = (index) => ({
    animationDelay: `${stampsDoneMs + index * LINE_GAP_MS}ms`,
  });
  const lines = morePedals > 0 ? 4 : 3;
  return (
    <HeroGradient variant="morning-light">
      <div className={styles.layout}>
        <AppBar title="게임" />
        <main className={styles.content}>
          <h1 className={styles.title}>오늘의 자전거 여행</h1>

          <section className={styles.card} aria-labelledby="passport-title">
            <div className={styles.header}>
              <h2 id="passport-title" className={styles.cardTitle}>
                도장 수첩
              </h2>
              <span className={styles.count}>
                {stamped.length} / {stampStops.length}
              </span>
            </div>

            <ul className={styles.stamps}>
              {stampStops.map((stop) => {
                const order = stampedStops.indexOf(stop);
                const received = order !== -1;
                const isNext = stop.id === nextStopId;
                const delay = received
                  ? STAMP_START_MS + order * STAMP_GAP_MS
                  : stampsDoneMs;
                return (
                  <li
                    key={stop.id}
                    className={`${styles.slot} ${styles[stop.key]} ${
                      received ? styles.received : styles.empty
                    }`}
                    style={{ '--delay': `${delay}ms` }}
                  >
                    <span className={styles.stamp}>{stop.stampName}</span>
                    <span className={styles.caption}>
                      {received ? '받았어요' : isNext ? '다음 목표' : ''}
                    </span>
                  </li>
                );
              })}
            </ul>

            <dl className={styles.stats}>
              <div className={styles.row} style={lineDelay(0)}>
                <dt>오늘 밟은 페달</dt>
                <dd className={styles.number}>{todayPedals}번</dd>
              </div>
              <div className={styles.row} style={lineDelay(1)}>
                <dt>달린 구간</dt>
                <dd>{route}</dd>
              </div>
            </dl>
            {morePedals > 0 && (
              <p className={styles.better} style={lineDelay(2)}>
                지난번보다 페달 {morePedals}번 더
              </p>
            )}
          </section>

          <div className={styles.ieumi} style={lineDelay(lines - 1)}>
            <Ieumi motion="bounce" size={280} className={styles.character} />
          </div>
        </main>

        <footer className={styles.actions}>
          <Button
            className={styles.action}
            style={lineDelay(lines)}
            onClick={onContinue}
          >
            계속 달리기
          </Button>
          <Button
            variant="ghost"
            size="medium"
            className={styles.action}
            style={lineDelay(lines + 1)}
            onClick={onMap}
          >
            지도 보기
          </Button>
        </footer>
      </div>
    </HeroGradient>
  );
}

export default Passport;
