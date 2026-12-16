import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { getAIAnalysisComparison, getAnalysisDays } from '../../api/index.js';
import { getComparisonSummary } from '../../api/analysisServer.js';
import { liveApiEnabled } from '../../api/transport.js';
import AppBar from '../../components/AppBar.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import ScrollToTop from '../../components/ScrollToTop.jsx';
import ScreenLoading from '../../components/ScreenLoading.jsx';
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

function DateHeader({ dates = [], onOpen }) {
  return (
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
      {dates.length > 0 && (
        <div className={styles.selectedDates}>
          {dates.map((day, index) => (
            <strong key={day.date} data-series={index}>
              {day.label}
            </strong>
          ))}
        </div>
      )}
    </section>
  );
}

function AnalysisStepRows({ before, after }) {
  const days = [before, after].filter((day) => day.aiAnalysis);
  if (days.length === 0) return null;

  return (
    <ul className={styles.aiSteps} aria-label="날짜별 AI 분석 걸음">
      {days.map(({ date, name, aiAnalysis: { left, right, warnings } }) => (
        <li key={date}>
          <time dateTime={date}>{name}</time>
          <p className={styles.aiStepCount}>
            AI 분석 걸음 왼발 {left.steps.toLocaleString('ko-KR')} · 오른발{' '}
            {right.steps.toLocaleString('ko-KR')}
          </p>
          {left.method === 'rule' && (
            <p>왼발 · 이 발은 센서 상태 때문에 규칙으로 계산했어요</p>
          )}
          {right.method === 'rule' && (
            <p>오른발 · 이 발은 센서 상태 때문에 규칙으로 계산했어요</p>
          )}
          {warnings.map((warning, index) => (
            <p key={index}>{warning}</p>
          ))}
        </li>
      ))}
    </ul>
  );
}

export function AnalysisContent({ data, onOpen, summary }) {
  const { before, after, difference, headlines } = data;
  const textLines = liveApiEnabled
    ? summary === undefined
      ? []
      : (summary?.textLines ?? [headlines.amount, headlines.strike])
    : [
        before.name + '보다 ' + after.name + '이 ~~',
        '내일은 평소 걷는 길로 천천히 걸어 보세요.',
      ];
  return (
    <main className={styles.content}>
      <DateHeader dates={[before, after]} onOpen={onOpen} />
      <div className={styles.bubbleWrap}>
        <Card className={styles.bubble}>
          <h2>AI분석 결과에요</h2>
          {textLines.length > 0 ? (
            <ul aria-live="polite">
              {textLines.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          ) : (
            <p role="status">오늘의 걸음을 정리하고 있어요.</p>
          )}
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
          {headlines?.amount ?? before.name + '보다 ' + after.name + '이'}
          {!headlines && difference && (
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
        <AnalysisStepRows before={before} after={after} />
        <ActivityComparison
          before={before}
          after={after}
          isMock={!liveApiEnabled}
        />
      </Card>
      <Card className={styles.card}>
        <h3>
          {headlines?.strike ?? (
            <>
              {before.name}보다 {after.name}에는
              <br />
              {before.heelPercent != null && after.heelPercent != null ? (
                <b>뒤꿈치부터 딛는 걸음이 늘었어요.</b>
              ) : (
                '—'
              )}
            </>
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
                  {day.heelPercent == null
                    ? '—'
                    : `${Number((100 - day.heelPercent).toFixed(1))}%`}
                </p>
              </div>
            </div>
          </div>
        ))}
      </Card>
      <Card className={styles.card}>
        <h3>
          {headlines?.rhythm ?? (
            <>
              {before.name}보다 {after.name}이{' '}
              {difference ? <b>왼발로 디디는 시간이 더 길어졌어요.</b> : '—'}
            </>
          )}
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
  const [retry, setRetry] = useState(0);
  const key = `${before ?? ''}/${after ?? ''}/${retry}`;
  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const sheetOpen =
    params.get('sheet') === 'compare' ||
    params.get('state') === 'S-04d' ||
    params.get('state') === 'date-picker';
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const days = await getAnalysisDays(signal);
      const selected =
        before &&
        after &&
        before !== after &&
        [before, after].every((date) => days.some((day) => day.date === date));
      const data =
        !liveApiEnabled || selected
          ? await getAIAnalysisComparison(before, after, signal)
          : null;
      if (!signal.aborted) setResult({ key, data, days });
      if (liveApiEnabled && data?.comparable && !signal.aborted) {
        const value = await getComparisonSummary(before, after, signal).catch(
          () => null,
        );
        if (!signal.aborted) setSummary({ key, value });
      }
    }
    load().catch(() => {
      if (!signal.aborted) setResult({ key, error: true });
    });
    return () => controller.abort();
  }, [before, after, key]);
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
          <ScreenLoading key={key}>
            오늘의 걸음을 정리하고 있어요.
          </ScreenLoading>
        ) : result.error ? (
          <main className={styles.content} role="alert">
            <p>오늘 요약을 불러오지 못했어요. 잠시 후 다시 확인해 주세요.</p>
            <Button onClick={() => setRetry((value) => value + 1)}>
              다시 시도
            </Button>
          </main>
        ) : result.data && result.data.comparable !== false ? (
          <AnalysisContent
            data={result.data}
            onOpen={openSheet}
            summary={summary?.key === key ? summary.value : undefined}
          />
        ) : (
          <main className={styles.content}>
            {result.days.length >= 2 && (
              <DateHeader
                dates={
                  result.data ? [result.data.before, result.data.after] : []
                }
                onOpen={openSheet}
              />
            )}
            {result.data && <AnalysisStepRows {...result.data} />}
            {(result.days.length < 2 || result.data?.comparable === false) && (
              <EmptyView
                data={liveApiEnabled ? null : { requiredSteps: 40 }}
                insufficient={result.data?.comparable === false}
              />
            )}
          </main>
        )}
      </HeroGradient>
      {ready && result.days?.length >= 2 && sheetOpen && (
        <AnalysisDateDialog
          days={result.days}
          dates={
            result.data ? [result.data.before.date, result.data.after.date] : []
          }
          onClose={closeSheet}
          onConfirm={(dates) =>
            setParams({ before: dates[0], after: dates[1] }, { replace: true })
          }
        />
      )}
    </>
  );
}
