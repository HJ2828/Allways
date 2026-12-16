import { useEffect, useState } from 'react';
import { getReportRhythm, getTodayWalk } from '../../api/index.js';
import { getDailySummary } from '../../api/analysisServer.js';
import { getParticipantContext } from '../../api/session.js';
import { liveApiEnabled } from '../../api/transport.js';
import { Navigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import ScrollToTop from '../../components/ScrollToTop.jsx';
import ScreenLoading from '../../components/ScreenLoading.jsx';
import ieumiShadow from '../../assets/jiwonmarch-design/s08/ieumi-shadow.svg';
import sunsetGlow from '../../assets/jiwonmarch-design/s08/sunset-glow.svg';
import sunsetHills from '../../assets/jiwonmarch-design/s08/sunset-hills.svg';
import sunset from '../../assets/jiwonmarch-design/s08/sunset.svg';
import tomorrowWalk from '../../assets/jiwonmarch-design/s08/tomorrow-walk.svg?raw';
import SummaryTimeline from './SummaryTimeline.jsx';
import GaitReport from './GaitReport.jsx';
import { useInView } from './useInView.js';
import styles from './SummaryPage.module.css';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function formatDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return `${month}월 ${day}일 · ${WEEKDAYS[date.getDay()]}요일`;
}

function SummaryContent() {
  const [rhythm, setRhythm] = useState([]);
  const [summary, setSummary] = useState(null);
  const [result, setResult] = useState({ status: 'loading', data: null });
  const [tomorrowRef, tomorrowVisible] = useInView(0.45, '0px 0px -96px 0px');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    getTodayWalk({ signal })
      .then((data) => {
        if (signal.aborted) return;
        setResult({ status: 'ready', data });
        if (!data) return;
        getReportRhythm(data.date, signal)
          .then((slots) => {
            if (!signal.aborted) setRhythm(slots);
          })
          .catch(() => {});
        if (liveApiEnabled)
          getDailySummary(data.date, 'daily', signal)
            .then((value) => {
              if (!signal.aborted) setSummary(value.textLines);
            })
            .catch(() => {});
      })
      .catch((error) => {
        if (import.meta.env.DEV)
          console.warn('[S-08] 오늘 요약을 불러오지 못했어요', error);
        if (!signal.aborted) setResult({ status: 'error', data: null });
      });
    return () => {
      controller.abort();
    };
  }, []);

  const { status, data } = result;

  return (
    <div className={styles.report}>
      <HeroGradient variant="sunset-glow">
        <AppBar title="오늘의 AI리포트" />

        {status === 'loading' && (
          <ScreenLoading>
            오늘의 걸음을 정리하고 있어요.
          </ScreenLoading>
        )}

        {status === 'error' && (
          <main className={styles.message} role="alert">
            오늘 요약을 불러오지 못했어요. 잠시 후 다시 확인해 주세요.
          </main>
        )}

        {status === 'ready' && !data && (
          <main className={styles.message}>
            오늘은 아직 걸음 기록이 없어요.
          </main>
        )}

        {data && (
          <main className={styles.content}>
            <p className={styles.date}>{formatDate(data.date)}</p>

            <section
              className={styles.sunsetScene}
              aria-label="오늘의 노을 풍경"
            >
              <img className={styles.sunsetGlow} src={sunsetGlow} alt="" />
              <img className={styles.sunset} src={sunset} alt="" />
              <img className={styles.sunsetHills} src={sunsetHills} alt="" />
              <img className={styles.ieumiShadow} src={ieumiShadow} alt="" />
              <Ieumi motion="nod" size={150} className={styles.ieumi} />
            </section>

            <section className={styles.greeting}>
              <h2>오늘도 수고했어요</h2>
              <p aria-live="polite">
                {summary?.[0] ?? '하루의 걸음을 함께 돌아봐요.'}
              </p>
            </section>

            <section className={styles.metrics} aria-label="오늘 걸음 요약">
              <div>
                <strong>{data.steps.toLocaleString('ko-KR')}</strong>
                <span>오늘의 걸음</span>
              </div>
              <div>
                <strong>
                  {data.walkMinutes == null ? '—' : data.walkMinutes + '분'}
                </strong>
                <span>함께 걸은 시간</span>
              </div>
            </section>

            <SummaryTimeline hourlyActivity={data.hourlyActivity} />

            <GaitReport record={data} rhythm={rhythm} />

            <section
              ref={tomorrowRef}
              className={`${styles.tomorrowCard} ${tomorrowVisible ? styles.tomorrowVisible : ''}`}
            >
              <p className={styles.tomorrowLabel}>내일의 걸음</p>
              <h2>내일도 오늘처럼</h2>
              <p aria-live="polite">
                {summary?.[1] ?? '편안하게 걸어 보세요.'}
              </p>
              <div
                className={styles.tomorrowIllustration}
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: tomorrowWalk }}
              />
            </section>
            <div className={styles.backToTop}>
              <ScrollToTop />
            </div>
          </main>
        )}
      </HeroGradient>
    </div>
  );
}

export default function SummaryPage() {
  if (getParticipantContext()?.participantType === 'visitor') {
    return <Navigate to={ROUTES.WALK} replace />;
  }
  return <SummaryContent />;
}
