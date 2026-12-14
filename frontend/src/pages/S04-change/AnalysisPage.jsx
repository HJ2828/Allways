import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getAIAnalysisComparison, getAnalysisDays } from '../../api/index.js';
import AppBar from '../../components/AppBar.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import ScrollToTop from '../../components/ScrollToTop.jsx';
import calendar from '../../assets/jiwonmarch-design/s04/calendar.svg';
import heelBefore from '../../assets/jiwonmarch-design/s04/heel-before.svg';
import heelAfter from '../../assets/jiwonmarch-design/s04/heel-after.svg';
import heelRatio from '../../assets/jiwonmarch-design/s04/heel-ratio-after.svg';
import tail from '../../assets/jiwonmarch-design/s04/bubble-tail.png';
import AnalysisDateDialog from './AnalysisDateDialog.jsx';
import { ActivityComparison } from './AnalysisCharts.jsx';
import RhythmDateComparison from './RhythmDateComparison.jsx';
import EmptyView from './EmptyView.jsx';
import styles from './AnalysisPage.module.css';

export function AnalysisContent({ data, onOpen }) {
  const { before, after, difference } = data;
  return (
    <main className={styles.content}>
      <section className={styles.dateHeader} aria-label="비교 날짜">
        <div>
          <p>비교할 날짜를 선택해주세요.</p>
          <Button
            variant="ghost"
            size="medium"
            className={styles.dateButton}
            onClick={onOpen}
          >
            <img src={calendar} alt="" />
            날짜 선택하기
          </Button>
        </div>
        <div className={styles.selectedDates}>
          <strong data-series="0">{before.label}</strong>
          <strong data-series="1">{after.label}</strong>
        </div>
      </section>
      <div className={styles.bubbleWrap}>
        <Card className={styles.bubble}>
          <h2>AI분석 결과에요</h2>
          <ul>
            <li>
              {before.name}보다 {after.name}이 ~~
            </li>
            <li>내일은 평소 걷는 길로 천천히 걸어 보세요.</li>
          </ul>
        </Card>
        <img className={styles.tail} src={tail} alt="" />
      </div>
      <section className={styles.hero}>
        <Ieumi motion="nod" size={120} />
        <h2>
          {before.name}과 {after.name}을<br />
          비교해봤어요
        </h2>
      </section>
      <Card className={styles.card}>
        <h3>
          {before.name}보다 {after.name}이
          {difference && (
            <>
              <br />
              <strong>
                {difference.walkMinutes}분,{' '}
                {difference.steps.toLocaleString('ko-KR')}
              </strong>{' '}
              걸음 더 걸었어요
            </>
          )}
        </h3>
        <div className={styles.totals}>
          {[before, after].map((day, i) => (
            <div key={day.date}>
              <span>{day.name}</span>
              <strong data-series={i}>
                {day.steps.toLocaleString('ko-KR')}
              </strong>
            </div>
          ))}
        </div>
        <ActivityComparison before={before} after={after} />
      </Card>
      <Card className={styles.card}>
        <h3>
          {before.name}보다 {after.name}에는
          <br />
          {before.heelPercent != null && after.heelPercent != null ? (
            <b>뒤꿈치부터 딛는 걸음이 늘었어요.</b>
          ) : (
            '—'
          )}
        </h3>
        {[before, after].map((day, i) => (
          <div className={styles.heelDay} key={day.date}>
            <p>{day.name}</p>
            <div className={styles.heelRow} data-series={i}>
              <img src={i === 0 ? heelBefore : heelAfter} alt="" />
              <div>
                <strong>
                  뒤꿈치가 먼저 닿는 경우{' '}
                  {day.heelPercent == null ? '—' : `${day.heelPercent}%`}
                </strong>
                {day.heelPercent === 80 && i === 1 ? (
                  <div className={styles.ratioImage}>
                    <img src={heelRatio} alt="뒤꿈치 80%, 그 외 20%" />
                  </div>
                ) : (
                  <div className={styles.ratio}>
                    <span style={{ width: `${day.heelPercent ?? 0}%` }} />
                  </div>
                )}
                <p>
                  뒤꿈치 {day.heelPercent == null ? '—' : `${day.heelPercent}%`}{' '}
                  · 그 외{' '}
                  {day.heelPercent == null ? '—' : `${100 - day.heelPercent}%`}
                </p>
              </div>
            </div>
          </div>
        ))}
      </Card>
      <Card className={styles.card}>
        <h3>
          {before.name}보다 {after.name}이{' '}
          {difference ? <b>왼발로 디디는 시간이 더 길어졌어요.</b> : '—'}
        </h3>
        <RhythmDateComparison
          key={`${before.date}/${after.date}`}
          before={before}
          after={after}
        />
      </Card>
      <p className={styles.disclaimer}>
        이 기록만으로 건강 상태를 판단하지 않아요.
      </p>
      <ScrollToTop />
    </main>
  );
}

export default function AnalysisPage() {
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);
  const [params, setParams] = useSearchParams();
  const before = params.get('before') ?? undefined,
    after = params.get('after') ?? undefined;
  const key = `${before ?? ''}/${after ?? ''}`;
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const sheetOpen =
    params.get('sheet') === 'compare' ||
    params.get('state') === 'S-04d' ||
    params.get('state') === 'date-picker';
  useEffect(() => {
    let active = true;
    Promise.all([getAIAnalysisComparison(before, after), getAnalysisDays()])
      .then(([data, days]) => {
        if (active) setResult({ key, data, days });
      })
      .catch(() => {
        if (active) setResult({ key, error: true });
      });
    return () => {
      active = false;
    };
  }, [before, after, key, retry]);
  const closeSheet = useCallback(
    () =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete('sheet');
          if (['S-04d', 'date-picker'].includes(next.get('state')))
            next.delete('state');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const openSheet = () =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('sheet', 'compare');
      return next;
    });
  const ready = result?.key === key;
  return (
    <>
      <HeroGradient variant="furon-soft">
        <AppBar title="AI분석" />
        {!ready ? (
          <main className={styles.content} aria-busy="true">
            오늘의 걸음을 정리하고 있어요.
          </main>
        ) : result.error ? (
          <main className={styles.content} role="alert">
            <p>오늘 요약을 불러오지 못했어요. 잠시 후 다시 확인해 주세요.</p>
            <Button onClick={() => setRetry((value) => value + 1)}>
              다시 시도
            </Button>
          </main>
        ) : result.data ? (
          <AnalysisContent data={result.data} onOpen={openSheet} />
        ) : (
          <main className={styles.content}>
            <EmptyView data={{ requiredSteps: 40 }} />
          </main>
        )}
      </HeroGradient>
      {ready && result.data && sheetOpen && (
        <AnalysisDateDialog
          days={result.days}
          dates={[result.data.before.date, result.data.after.date]}
          onClose={closeSheet}
          onConfirm={(dates) =>
            setParams({ before: dates[0], after: dates[1] }, { replace: true })
          }
        />
      )}
    </>
  );
}
