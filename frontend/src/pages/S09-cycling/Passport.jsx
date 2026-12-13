import { useLayoutEffect, useRef, useState } from 'react';
import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import styles from './Passport.module.css';

// 도장 하나가 찍히는 간격, 첫 도장까지
const STAMP_START_MS = 400;
const STAMP_GAP_MS = 550;
// 도장을 다 찍은 뒤 아래 줄이 하나씩 뜨는 간격
const LINE_GAP_MS = 300;

// 이음이(bounce) 그림 안에서 실제로 보이는 부분: 위 10%, 아래 13%는 투명 (정지 그림 알파 36~314 / 360)
const IEUMI_TOP_PAD = 36 / 360;
const IEUMI_BOTTOM_PAD = 46 / 360;
const IEUMI_MIN = 140;
const IEUMI_MAX = 280;
// 카드 글자·아래 버튼과 띄울 간격
const IEUMI_GAP = 8;

// 카드 글자 아래 ~ 아래 버튼 위의 빈 곳에 이음이를 가운데에 최대한 크게 (화면 높이에 따라 140~280)
// 카드 글자는 절대 가리지 않고, 아래쪽 투명한 부분만 버튼 자리에 걸칠 수 있습니다.
function useIeumiBox(cardRef, mainRef, buttonRef) {
  const [box, setBox] = useState(null);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const main = mainRef.current;
    const bar = buttonRef.current?.parentElement; // BottomActions의 고정된 버튼 자리
    if (!card || !main || !bar) return undefined;

    const update = () => {
      // 스크롤과 상관없이 (스크롤 0 기준) 계산. 버튼 자리는 화면에 고정
      const scrollY = window.scrollY;
      const cardRect = card.getBoundingClientRect();
      const padding = parseFloat(getComputedStyle(card).paddingBottom) || 0;
      const textBottom = cardRect.bottom + scrollY - padding;
      const mainTop = main.getBoundingClientRect().top + scrollY;
      const visibleTop = textBottom + IEUMI_GAP;
      const visibleBottom = bar.getBoundingClientRect().top - IEUMI_GAP;
      const visibleRatio = 1 - IEUMI_TOP_PAD - IEUMI_BOTTOM_PAD;
      const size = Math.min(
        Math.max((visibleBottom - visibleTop) / visibleRatio, IEUMI_MIN),
        IEUMI_MAX,
      );
      // 보이는 발끝을 버튼 바로 위에 두되, 머리가 카드 글자를 넘지 않게
      const top = Math.max(
        visibleBottom - size * (1 - IEUMI_BOTTOM_PAD),
        visibleTop - size * IEUMI_TOP_PAD,
      );
      setBox({ size: Math.round(size), top: Math.round(top - mainTop) });
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(card);
    observer.observe(bar);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [cardRef, mainRef, buttonRef]);

  return box;
}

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
  const cardRef = useRef(null);
  const mainRef = useRef(null);
  const buttonRef = useRef(null);
  const ieumiBox = useIeumiBox(cardRef, mainRef, buttonRef);

  return (
    <HeroGradient variant="morning-light">
      <AppBar title="게임" />
      <main ref={mainRef} className={styles.content}>
        <h1 className={styles.title}>오늘의 자전거 여행</h1>

        <section
          ref={cardRef}
          className={styles.card}
          aria-labelledby="passport-title"
        >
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

        {ieumiBox && (
          <div
            className={styles.ieumi}
            style={{
              ...lineDelay(lines - 1),
              top: ieumiBox.top,
              left: `calc(50% - ${ieumiBox.size / 2}px)`,
            }}
          >
            <Ieumi motion="bounce" size={ieumiBox.size} />
          </div>
        )}
      </main>

      <BottomActions>
        <Button
          ref={buttonRef}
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
      </BottomActions>
    </HeroGradient>
  );
}

export default Passport;
