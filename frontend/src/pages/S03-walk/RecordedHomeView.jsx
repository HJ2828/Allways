import { ROUTES } from '../../app/routes.js';
import Ieumi from '../../components/Ieumi.jsx';
import LinkCard from '../../components/LinkCard.jsx';
import activityAura from '../../assets/walk/activity-aura.svg';
import IeumiBubble from './IeumiBubble.jsx';
import WalkTimeline from './WalkTimeline.jsx';
import WeekRow from './WeekRow.jsx';
import { formatDateWithWeekday, formatNumber } from './format.js';
import styles from './WalkPage.module.css';

export default function RecordedHomeView({ data, noRecord = false }) {
  const today = noRecord ? data.emptyHome : data.today;
  const week = noRecord ? data.emptyHome.week : data.week;

  return (
    <main className={styles.content}>
      <WeekRow days={week} />
      <p className={styles.date}>{formatDateWithWeekday(today.date)}</p>

      <div className={styles.leg}>
        <IeumiBubble
          message={noRecord ? '오늘 기록이 없어요' : today.comparison.message}
          caption={noRecord ? '밖으로 나가 함께 걸어볼까요?' : undefined}
        />
        <section className={styles.section} aria-label="오늘 활동">
          <div className={styles.hero}>
            <img className={styles.aura} src={activityAura} alt="" />
            <Ieumi motion="walking" size={196} className={styles.ieumi} />
          </div>
          <p className={styles.walkedToday}>
            {noRecord ? '활동을 시작해 보세요' : '오늘도 걸었어요'}
          </p>
          <div className={styles.activity}>
            <p className={styles.activitySummary}>
              {noRecord
                ? '걸음을 기록할 준비가 되었어요.'
                : `${today.walkMinutes}분 동안 ${formatNumber(today.steps)}걸음 걸었어요.`}
            </p>
            <WalkTimeline
              minutesByTwoHours={today.minutesByTwoHours}
              showCaption={false}
            />
          </div>
        </section>
      </div>

      <div className={styles.homeLinks}>
        {!noRecord && (
          <div className={styles.reportLink}>
            <LinkCard
              to={ROUTES.SUMMARY}
              title="오늘의 AI 리포트"
              description="AI분석을 통해 오늘의 걸음 확인하기"
            />
          </div>
        )}
        <LinkCard
          to={{
            pathname: ROUTES.WALK,
            search: '?state=live',
          }}
          title="실시간 걸음 확인하기"
          description="실시간으로 내 걸음 확인하기"
        />
        <LinkCard
          to={ROUTES.CALIBRATION}
          title="측정값이 다르게 느껴진다면?"
          description="내 걸음 다시 측정하기"
        />
      </div>
    </main>
  );
}
