import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { getChangeDetail, getChangeOverview } from '../../api/index.js';
import ScreenPlaceholder from '../../app/ScreenPlaceholder.jsx';
import AppBar from '../../components/AppBar.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import ScreenLoading from '../../components/ScreenLoading.jsx';
import { ROUTES } from '../../app/routes.js';
import { getParticipantContext } from '../../api/session.js';
import { useScreenState } from '../../hooks/useScreenState.js';
import ChangedView from './ChangedView.jsx';
import CollectingView from './CollectingView.jsx';
import CompareDaySheet from './CompareDaySheet.jsx';
import CompareHeader from './CompareHeader.jsx';
import DetailView from './DetailView.jsx';
import EmptyView from './EmptyView.jsx';
import SimilarView from './SimilarView.jsx';
import styles from './ChangePage.module.css';
import AnalysisPage from './AnalysisPage.jsx';

// S-04 변화. 화면 흐름도(v2.5) 순서대로 상태를 하나씩 만듭니다.
// 지금 있는 상태: default(S-04a 첫 화면, 비교할 날이 없으면 S-04b), S-04a(변화 안내 전체), S-04b(비교할 날 없음),
// S-04c(세부 분석), S-04d(비교할 날 선택 시트), S-04e-1(비슷해요), S-04e-2(걸음 모으는 중). 아직 없는 상태는 빈 페이지를 보여 줍니다.
const VIEW_BY_KIND = {
  collecting: CollectingView,
  changed: ChangedView,
  detail: DetailView,
  empty: EmptyView,
  similar: SimilarView,
};

function ChangePage() {
  const state = useScreenState();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // S-04c에서 고른 이전·이후 날짜, 그리고 지금 날짜를 바꾸는 칸 (before | after)
  const beforeDate = searchParams.get('before') ?? undefined;
  const afterDate = searchParams.get('after') ?? undefined;
  const pick = state === 'S-04c' ? searchParams.get('pick') : null;
  // 위쪽 [날짜 바꾸기]로 고른 비교할 날 (S-04e-2에서 씁니다)
  const compareDate = searchParams.get('compare') ?? undefined;
  // S-04d 비교할 날 선택 시트: ?state=S-04d 는 S-04a 첫 화면 위에, &sheet=compare 는 지금 화면 위에 띄웁니다
  const sheetOpen =
    state === 'S-04d' || searchParams.get('sheet') === 'compare';
  const viewState = state === 'S-04d' ? 'default' : state;
  const [result, setResult] = useState({ state: null, data: null });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load =
      state === 'S-04c'
        ? getChangeDetail(beforeDate, afterDate, signal)
        : getChangeOverview(state, compareDate, signal);
    load
      .then((data) => {
        if (!signal.aborted) setResult({ state, data });
      })
      .catch((error) => {
        if (!signal.aborted) setResult({ state, error });
      });
    return () => controller.abort();
  }, [state, beforeDate, afterDate, compareDate]);

  if (result.state !== state) {
    return (
      <HeroGradient variant="morning-light">
        <AppBar title={viewState === 'S-04c' ? '세부 분석' : '변화'} />
        <ScreenLoading key={state} />
      </HeroGradient>
    );
  }
  if (result.error)
    return (
      <HeroGradient variant="morning-light">
        <AppBar title="변화" />
        <main className={styles.content} role="alert">
          {result.error.message}
        </main>
      </HeroGradient>
    );
  const View = result.data && VIEW_BY_KIND[result.data.kind];
  if (!View) return <ScreenPlaceholder screenId="S-04" screenName="변화" />;
  // S-04c 세부 분석은 제목이 "세부 분석"이고, 위쪽 "…과 비교" 줄 대신 이전·이후 날짜 칸을 씁니다
  const isDetail = result.data.kind === 'detail';

  // S-04c 날짜 바꾸기: 시트를 닫거나 날을 고르면 S-04c에 그대로 머뭅니다
  const setDetailDates = (next) => {
    const { before, after } = result.data;
    setSearchParams(
      {
        state: 'S-04c',
        before: next.before ?? before.date,
        after: next.after ?? after.date,
      },
      { replace: true },
    );
  };

  // 위쪽 [날짜 바꾸기]: 지금 화면 주소에 &sheet=compare 를 붙여 그 위에 시트를 엽니다
  const sheetParams = new URLSearchParams(searchParams);
  sheetParams.set('sheet', 'compare');
  const closeSheet = () => {
    if (state === 'S-04d') {
      navigate(ROUTES.CHANGE);
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('sheet');
    setSearchParams(next, { replace: true });
  };
  const confirmSheet = (date) => {
    // 걸음 모으는 중(S-04e-2)은 비교할 날만 바꾸고 이 화면에 머뭅니다
    if (result.data.kind === 'collecting') {
      setSearchParams({ state, compare: date }, { replace: true });
      return;
    }
    // 화면 흐름도 v2.5: S-04d → S-04a. 고른 날의 비교 값은 Figma에 없어 화면 값은 그대로입니다.
    navigate(`${ROUTES.CHANGE}?state=S-04a`);
  };

  return (
    <>
      <HeroGradient variant="morning-light">
        <AppBar title={isDetail ? '세부 분석' : '변화'} />
        <main className={styles.content} data-state={state}>
          {/* S-04b(비교할 날 없음)는 비교하는 날이 없어 "…과 비교" 줄도 없습니다 */}
          {!isDetail && result.data.kind !== 'empty' && (
            <CompareHeader
              compareDay={result.data.compareDay}
              compareDate={result.data.compareDate}
              sheetHref={`${ROUTES.CHANGE}?${sheetParams}`}
            />
          )}
          <View data={result.data} state={viewState} />
        </main>
      </HeroGradient>
      {/* 시트는 HeroGradient 밖에 둡니다. HeroGradient가 isolation: isolate로 쌓임 맥락을 만들어,
          안에 두면 시트(z-index 100)가 하단 탭(z-index 10)보다 아래에 그려집니다. */}
      {sheetOpen && (
        <CompareDaySheet
          selectedDate={compareDate}
          onClose={closeSheet}
          onConfirm={confirmSheet}
        />
      )}
      {isDetail && (pick === 'before' || pick === 'after') && (
        <CompareDaySheet
          key={pick}
          selectedDate={result.data[pick].date}
          includeToday={pick === 'after'}
          // 이전 날은 이후 날보다 앞, 이후 날은 이전 날보다 뒤여야 합니다
          isAvailable={(date) =>
            pick === 'before'
              ? date < result.data.after.date
              : date > result.data.before.date
          }
          onClose={() => setDetailDates({})}
          onConfirm={(date) => setDetailDates({ [pick]: date })}
        />
      )}
    </>
  );
}

export default function ChangeRoute() {
  const state = useScreenState();
  if (getParticipantContext()?.participantType === 'visitor') {
    return <Navigate to={ROUTES.WALK} replace />;
  }
  return ['default', 'S-04a', 'S-04d', 'date-picker'].includes(state) ? (
    <AnalysisPage />
  ) : (
    <ChangePage />
  );
}
