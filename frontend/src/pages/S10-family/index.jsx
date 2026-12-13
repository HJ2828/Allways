import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { getFamilyShare, saveFamilyShareSettings } from '../../api/index.js';
import { ROUTES } from '../../app/routes.js';
import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import InsoleIndicator from '../../components/InsoleIndicator.jsx';
import SettingsRow from '../../components/SettingsRow.jsx';
import { useScreenState } from '../../hooks/useScreenState.js';
import styles from './FamilyPage.module.css';

// 나눌 내용 목록 (Figma "나눔 항목")
const SHARE_ITEMS = [
  {
    key: 'shareSteps',
    title: '걸음 수',
    description: '가족에게 주간 합계만 보여요',
  },
  {
    key: 'shareWalkDays',
    title: '걸은 날 수',
    description: '한 주에 걸은 날 수만 보여요',
  },
  {
    key: 'shareDifferentDays',
    title: '평소와 달랐던 날 수',
    description: '문장은 보내지 않고 날 수만 보여요',
  },
];

// 아직 [저장하기]를 누르지 않은 나눌 내용 선택.
// S-10b 가족 화면에 다녀와도 S-10a에서 켜고 끈 값이 그대로 남도록, 앱을 연 동안 기억합니다.
// [저장하기]를 누르면 비웁니다 (그 뒤에는 저장된 값을 씁니다).
let draftSettings = null;

// S-10b 가족 화면: 가족이 보는 한 주 요약
// S-10a에서 켠 항목만 보여 줍니다 (저장 전이면 지금 고른 값, 아니면 저장된 값).
function FamilyWeekView() {
  const navigate = useNavigate();
  const [week, setWeek] = useState(null);
  const [shared, setShared] = useState(null);

  useEffect(() => {
    let ignore = false;
    getFamilyShare().then((data) => {
      if (ignore) return;
      setWeek(data.week);
      setShared(draftSettings ?? data.settings);
    });
    return () => {
      ignore = true;
    };
  }, []);

  return (
    <HeroGradient variant="morning-light">
      <AppBar title="가족의 한 주" />
      <main
        className={`${styles.content} ${styles.weekContent}`}
        data-state="S-10b"
      >
        {week && shared && (
          <>
            <p className={styles.weekLabel}>{week.weekLabel}</p>
            {shared.shareSteps && (
              <Card className={styles.weekCard}>
                <p className={styles.weekCardLabel}>이번 주 걸음</p>
                <p className={styles.previewNumber}>
                  {week.weeklySteps.toLocaleString('ko-KR')}걸음
                </p>
              </Card>
            )}
            {shared.shareWalkDays && (
              <Card className={styles.daysCard}>
                <div className={styles.daysHeader}>
                  <p className={styles.weekCardLabel}>걸은 날</p>
                  <p className={styles.daysCount}>{week.walkDays}일</p>
                </div>
                <ul className={styles.days}>
                  {week.dayLabels.map((name, index) => (
                    <li key={week.dayDates[index]} className={styles.day}>
                      <span
                        className={`${styles.dayDot} ${week.walkedByDay[index] ? styles.walked : ''}`}
                        role="img"
                        aria-label={`${week.dayDates[index]} ${name}요일 ${week.walkedByDay[index] ? '걸었어요' : '걷지 않았어요'}`}
                      />
                      <span className={styles.dayName} aria-hidden="true">
                        {name}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {shared.shareDifferentDays && (
              <Card className={styles.differentCard}>
                <p className={styles.differentTitle}>
                  이번 주 걸음이 평소와 달랐던 날: {week.differentDays}일
                </p>
                <p className={styles.differentNote}>
                  어떤 점이 달랐는지는 보내지 않아요.
                </p>
              </Card>
            )}
          </>
        )}
      </main>
      {/* S-10a 가족과 나누기로 돌아갑니다. */}
      <BottomActions>
        <p className={styles.footerNote}>
          본인이 나누기로 한 내용만 보여요.
          <br />
          실시간 알림은 보내지 않아요.
        </p>
        <Button variant="secondary" onClick={() => navigate(ROUTES.FAMILY)}>
          돌아가기
        </Button>
      </BottomActions>
    </HeroGradient>
  );
}

function FamilyPage() {
  const state = useScreenState();
  if (state === 'S-10b') return <FamilyWeekView />;
  return <FamilyShareView />;
}

function FamilyShareView() {
  const navigate = useNavigate();
  const [family, setFamily] = useState(null);
  const [settings, setSettings] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let ignore = false;
    getFamilyShare().then((data) => {
      if (ignore) return;
      setFamily(data);
      setSettings(draftSettings ?? data.settings);
    });
    return () => {
      ignore = true;
    };
  }, []);

  const save = async () => {
    setSaving(true);
    await saveFamilyShareSettings(settings);
    draftSettings = null;
    setSaving(false);
    setSaved(true);
  };

  return (
    <HeroGradient variant="morning-light">
      <AppBar
        title="가족과 나누기"
        right={<InsoleIndicator time="방금 전" />}
      />
      <main className={styles.content} data-state="default">
        {settings && (
          <>
            <Card className={styles.shareCard} aria-label="나눌 내용 고르기">
              {SHARE_ITEMS.map((item, index) => (
                <div key={item.key}>
                  {index > 0 && <div className={styles.divider} />}
                  <SettingsRow
                    title={item.title}
                    description={item.description}
                    checked={settings[item.key]}
                    onChange={(next) => {
                      const nextSettings = { ...settings, [item.key]: next };
                      draftSettings = nextSettings;
                      setSettings(nextSettings);
                      setSaved(false);
                    }}
                  />
                </div>
              ))}
            </Card>

            <section className={styles.preview}>
              <h2 className={styles.previewTitle}>지금 가족에게 보이는 내용</h2>
              {/* 누르면 S-10b 가족 화면으로 이동합니다. 가족 화면에는 지금 고른 설정이 보입니다. */}
              <Card
                as={Link}
                to={`${ROUTES.FAMILY}?state=S-10b`}
                className={`${styles.previewCard} ${styles.previewLink}`}
                aria-label="가족 화면 보기"
              >
                <span className={styles.chevron} aria-hidden="true">›</span>
                {settings.shareSteps && (
                  <>
                    <p className={styles.previewLabel}>이번 주 걸음</p>
                    <p className={styles.previewNumber}>
                      {family.week.weeklySteps.toLocaleString('ko-KR')}걸음
                    </p>
                  </>
                )}
                {settings.shareWalkDays && (
                  <p className={styles.previewLine}>
                    걸은 날 {family.week.walkDays}일
                  </p>
                )}
                {settings.shareDifferentDays && (
                  <p className={styles.previewLine}>
                    평소와 달랐던 날 {family.week.differentDays}일
                  </p>
                )}
                {!SHARE_ITEMS.some((item) => settings[item.key]) && (
                  <p className={styles.previewLine}>
                    보여 줄 내용을 골라 주세요.
                  </p>
                )}
              </Card>
            </section>
            {saved && (
              <p className={styles.savedNotice} role="status">
                저장했어요.
              </p>
            )}
          </>
        )}
      </main>
      {/* 왼쪽 돌아가기(보조) + 오른쪽 저장하기(주요), 반씩 나눠 씁니다. 돌아갈 곳은 S-01a 기기 화면입니다. */}
      <BottomActions layout="row">
        <Button variant="secondary" onClick={() => navigate(ROUTES.DEVICE)}>
          돌아가기
        </Button>
        <Button onClick={save} disabled={!settings || saving}>
          저장하기
        </Button>
      </BottomActions>
    </HeroGradient>
  );
}

export default FamilyPage;
