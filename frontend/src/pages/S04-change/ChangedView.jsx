import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import MetricStatusList from './MetricStatusList.jsx';
import StatusChip from './StatusChip.jsx';
import styles from './ChangePage.module.css';
import FillTrack from './FillTrack.jsx';

// S-04a 변화 안내: 비교하는 날과 달라진 점이 있을 때
// state 'default'와 'S-04a' 모두 Figma "S-04a · 변화 안내" 전체를 보여 줍니다.
// ("· 첫 화면" 프레임은 긴 화면의 윗부분이라 따로 만들지 않습니다. AGENTS.md F6)
// [세부 분석 보기]는 한 번만 두고 S-04c로 갑니다. 내려 읽는 동안 하단 탭 바로 위에 붙어 따라오다가
// 제자리에 닿으면 내려앉습니다 (S-03 [맨 위로 돌아가기]와 같은 방식).
function CompareBar({ label, value, barMax, valueLabel, muted }) {
  const percent = Math.min(100, Math.round((value / barMax) * 100));
  return (
    <div className={styles.compareBarRow}>
      <span className={styles.compareBarLabel}>{label}</span>
      <FillTrack
        percent={percent}
        fillClassName={muted ? styles.before : styles.after}
        aria-hidden="true"
      />
      <span className={styles.footSteps}>{valueLabel}</span>
    </div>
  );
}

function ChangeCard({ change, compareDay }) {
  return (
    <Card className={styles.changeCard}>
      <StatusChip tone="brand">달라졌어요</StatusChip>
      <h3 className={styles.cardTitle}>{change.summary}</h3>
      <p className={styles.caption}>{change.detail}</p>
      <CompareBar
        label={compareDay}
        value={change.before.value}
        valueLabel={change.before.label}
        barMax={change.barMax}
        muted
      />
      <CompareBar
        label="오늘"
        value={change.after.value}
        valueLabel={change.after.label}
        barMax={change.barMax}
      />
    </Card>
  );
}

function ChangedView({ data }) {
  const navigate = useNavigate();

  return (
    <>
      <div className={styles.hero}>
        <Ieumi motion="nod" size={120} />
        <h2 className={styles.heroTitle}>
          {data.compareDay}와 달라진 점이
          <br />
          {data.changes.length}가지 있어요
        </h2>
      </div>

      {data.changes.map((change) => (
        <ChangeCard
          key={change.id}
          change={change}
          compareDay={data.compareDay}
        />
      ))}

      <MetricStatusList title="비슷한 점" metrics={data.metrics} />

      <p className={styles.note}>{data.compareDate} 걸음과 비교했어요</p>

      <section className={styles.nextStep}>
        <p className={styles.nextStepLabel}>다음 걸음</p>
        <p className={styles.nextStepText}>{data.nextStep}</p>
      </section>

      {/* Figma 순서: S-04a → S-04d → S-04c 세부 분석 */}
      <div className={styles.stickyAction}>
        <Button onClick={() => navigate(`${ROUTES.CHANGE}?state=S-04c`)}>
          세부 분석 보기
        </Button>
      </div>

      <p className={styles.note}>이 기록만으로 건강 상태를 판단하지 않아요.</p>
    </>
  );
}

export default ChangedView;
