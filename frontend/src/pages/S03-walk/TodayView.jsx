import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import LinkCard from '../../components/LinkCard.jsx';
import activityAura from '../../assets/walk/activity-aura.svg';
import WeekRow from './WeekRow.jsx';
import IeumiBubble from './IeumiBubble.jsx';
import WalkTimeline from './WalkTimeline.jsx';
import GaitRecordCard from './GaitRecordCard.jsx';
import FootContactCard from './FootContactCard.jsx';
import ExperimentalToggle from './ExperimentalToggle.jsx';
import ExperimentalCard from './ExperimentalCard.jsx';
import {
  formatDateWithWeekday,
  formatMonthDay,
  formatNumber,
} from './format.js';
import { scrollBehavior } from './scroll.js';
import styles from './WalkPage.module.css';

// 상세 기록 및 실험 지표 펼침 (Figma "S-03a · 실험 지표 펼침")
// 접힌 "실험 지표" 카드를 누르면 ?state=experimental 로 바뀌고, 펼친 카드의 머리줄을 누르면 다시 접힙니다.
// data: { today: WalkRecord, week: WeekDay[], device: DeviceStatus }
// experimental: 실험 지표를 펼쳐 보여줄지
function TodayView({ data, experimental = false }) {
  const { today, week, device } = data;
  const recordRef = useRef(null);
  const measurementRef = useRef(null);
  const { hash } = useLocation();
  const [, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (hash !== '#measurement') return;
    const measurement = measurementRef.current;
    measurement?.focus({ preventScroll: true });
    measurement?.scrollIntoView({ block: 'start' });
  }, [hash]);

  // 펼치고 접어도 스크롤 위치는 그대로 둡니다.
  const setExperimental = (open) => {
    setSearchParams(
      { state: open ? 'experimental' : 'details' },
      {
        replace: true,
        preventScrollReset: true,
      },
    );
  };

  const scrollToRecord = () => {
    recordRef.current?.scrollIntoView({
      behavior: scrollBehavior(),
      block: 'start',
    });
  };
  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  // 첫 화면은 버튼 없이 "오늘 걸었던 순간"까지 다 보이게 두고, 내리기 시작하면 첫 버튼이 올라옵니다.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <main className={styles.content}>
      <WeekRow days={week} />

      <p className={styles.date}>{formatDateWithWeekday(today.date)}</p>

      {/* 버튼 이어달리기: 구간마다 버튼이 화면 아래에 붙어 따라오다가,
          구간이 끝나면 제자리에 내려앉고 다음 구간의 버튼이 이어받습니다. */}
      <div className={styles.leg}>
        <IeumiBubble
          message={today.comparison.message}
          caption={
            today.comparison.baselineDate
              ? `${formatMonthDay(today.comparison.baselineDate)} 평소 걸음과 비교했어요`
              : undefined
          }
        />

        {/* 01 오늘 활동 */}
        <section className={styles.section} aria-label="오늘 활동">
          <div className={styles.hero}>
            <img
              className={styles.aura}
              src={activityAura}
              alt=""
              aria-hidden="true"
            />
            <Ieumi motion="walking" size={196} className={styles.ieumi} />
          </div>
          <p className={styles.walkedToday}>오늘도 걸었어요</p>
          <div className={styles.activity}>
            <p className={styles.activitySummary}>
              {today.walkMinutes != null && today.walkMinutes + '분 동안 '}
              {formatNumber(today.steps)}걸음 걸었어요.
            </p>
            {today.stepsPerMinute != null && (
              <p className={styles.cadence}>분당 {today.stepsPerMinute}걸음</p>
            )}
            <WalkTimeline hourlyActivity={today.hourlyActivity} />
          </div>
        </section>

        {/* 02 오늘의 걸음 특징 */}
        <section className={styles.section}>
          <h2 className={styles.sectionLabel}>오늘의 걸음 특징</h2>
          <p className={styles.observation}>{today.observation.title}</p>
          <p className={styles.lead}>{today.observation.note}</p>
        </section>

        <div
          className={`${styles.baton} ${scrolled ? '' : styles.batonWaiting}`}
        >
          <Button onClick={scrollToRecord}>내 걸음 기록 보기</Button>
        </div>
        <p className={styles.hint}>아래에서 자세한 기록을 볼 수 있어요.</p>
      </div>

      <div className={styles.leg}>
        {/* 03 자세한 걸음 기록 ("내 걸음 기록 보기"를 누르면 여기로 스크롤) */}
        <section ref={recordRef} className={styles.section}>
          <h2 className={styles.sectionTitle}>자세한 걸음 기록</h2>
          <p className={styles.lead}>
            발을 얼마나 오래 디디는지, 어떻게 디디는지 살펴봐요.
          </p>
          <GaitRecordCard
            contactTime={today.contactTime}
            heelStrikePercent={today.heelStrikePercent}
            stepIntervalVariationPercent={today.stepIntervalVariationPercent}
          />
        </section>

        {/* Figma의 "보행 지표 상세 화면" 버튼은 갈 화면(S-03-D01)이 없어 숨깁니다. */}

        {/* 측정 기록 */}
        <section
          id="measurement"
          ref={measurementRef}
          className={styles.section}
          tabIndex={-1}
          aria-labelledby="measurement-title"
        >
          <h2 id="measurement-title" className={styles.sectionTitle}>
            측정 기록
          </h2>
          <p className={styles.measureLead}>
            인솔이 측정한 발의 눌림과 착지 기록이에요.
          </p>
          <FootContactCard footContact={device.footContact} />
          {today.landingAngle &&
            (experimental ? (
              <ExperimentalCard
                landingAngle={today.landingAngle}
                onCollapse={() => setExperimental(false)}
              />
            ) : (
              <ExperimentalToggle onClick={() => setExperimental(true)} />
            ))}
          {!data.visitor && (
            <LinkCard
              to={ROUTES.SUMMARY}
              title="오늘 요약"
              description="오늘의 걸음과 평소 대비 변화"
            />
          )}
          <LinkCard
            to={ROUTES.CALIBRATION}
            title="센서 보정"
            description="측정값이 다르게 느껴질 때"
          />
        </section>

        <div className={styles.baton}>
          <Button variant="secondary" onClick={scrollToTop}>
            맨 위로 돌아가기
          </Button>
        </div>
      </div>
    </main>
  );
}

export default TodayView;
