import { useState } from 'react';
import { ROUTES } from '../routes.js';
import AppBar from '../../components/AppBar.jsx';
import Badge from '../../components/Badge.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import BottomSheet from '../../components/BottomSheet.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import { HERO_VARIANTS } from '../../components/heroVariants.js';
import Ieumi from '../../components/Ieumi.jsx';
import { IEUMI_MOTIONS } from '../../components/ieumiMotions.js';
import InsoleC4 from '../../components/InsoleC4.jsx';
import InsoleMap from '../../components/InsoleMap.jsx';
import { INSOLE_STATES } from '../../components/insoleStates.js';
import LinkCard from '../../components/LinkCard.jsx';
import ModalDialog from '../../components/ModalDialog.jsx';
import SettingsRow from '../../components/SettingsRow.jsx';
import StepProgress from '../../components/StepProgress.jsx';
import Toggle from '../../components/Toggle.jsx';
import styles from './ComponentsPage.module.css';

// 개발 확인용 페이지 (/dev/components). 실제 서비스 화면이 아닙니다.
// 공통 컴포넌트를 종류·상태별로 한곳에 모아, Figma와 나란히 놓고 비교할 때 씁니다.

const VARIANTS = ['primary', 'secondary', 'ghost', 'destructive'];
const SIZES = ['large', 'medium'];
// S-03 "발에 실린 힘" 카드의 값
const PRESSURE_SAMPLE = {
  left: { forefootInner: 3, forefootOuter: 2, heel: 5 },
  right: { forefootInner: 4, forefootOuter: 1, heel: 5 },
};
const noop = () => {};

const STATES = [
  { key: 'default', label: '기본', props: {} },
  { key: 'pressed', label: '눌림', props: { 'data-state': 'pressed' } },
  { key: 'disabled', label: '비활성', props: { disabled: true } },
];

function Section({ title, children }) {
  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

function ComponentsPage() {
  const [hero, setHero] = useState('morning-light');
  const [actionLayout, setActionLayout] = useState('stack');
  const [actionCount, setActionCount] = useState(2);
  const [insoleState, setInsoleState] = useState('walking');
  const [toggleOn, setToggleOn] = useState(false);
  const [rowOn, setRowOn] = useState(false);
  const [progress, setProgress] = useState(12);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <HeroGradient variant={hero}>
      <AppBar title="공통 컴포넌트" />
      <main className={styles.page}>
        <Section title="HeroGradient">
          <p className={styles.note}>지금 이 페이지 배경: {hero}</p>
          <div className={styles.chips}>
            {HERO_VARIANTS.map((v) => (
              <Button
                key={v}
                size="medium"
                variant={v === hero ? 'primary' : 'secondary'}
                onClick={() => setHero(v)}
              >
                {v}
              </Button>
            ))}
          </div>
        </Section>

        <Section title="Button">
          <p className={styles.note}>S-03 실제 버튼</p>
          <Button variant="primary">내 걸음 기록 보기</Button>
          <Button variant="secondary">맨 위로 돌아가기</Button>
          {VARIANTS.map((variant) => (
            <div key={variant} className={styles.group}>
              <p className={styles.note}>{variant}</p>
              {SIZES.map((size) =>
                STATES.map((state) => (
                  <Button
                    key={`${size}-${state.key}`}
                    variant={variant}
                    size={size}
                    {...state.props}
                  >
                    {size} · {state.label}
                  </Button>
                )),
              )}
            </div>
          ))}
        </Section>

        <Section title="Card">
          <Card>
            <h3 className={styles.cardTitle}>두 발을 디딘 시간</h3>
            <p className={styles.cardBody}>흰 바탕, 모서리 24, 안쪽 여백 16</p>
          </Card>
        </Section>

        <Section title="LinkCard">
          <LinkCard
            to={ROUTES.SUMMARY}
            title="오늘 요약"
            description="오늘의 걸음과 평소 대비 변화"
          />
          <LinkCard
            to={ROUTES.CALIBRATION}
            title="센서 보정"
            description="측정값이 다르게 느껴질 때"
          />
        </Section>

        <Section title="Badge">
          <div className={styles.row}>
            <Badge type="count" count={2} />
            <Badge type="dot" aria-label="새 항목" />
            <Badge type="experimental" />
          </div>
        </Section>

        <Section title="Ieumi">
          <p className={styles.note}>기본 크기 140 · 반복 재생</p>
          <Ieumi motion="walking" />
          <p className={styles.note}>한 번만 재생 (loop=false)</p>
          <Ieumi motion="greet" loop={false} />
          <p className={styles.note}>모션 {IEUMI_MOTIONS.length}개 (크기 96)</p>
          <div className={styles.grid}>
            {IEUMI_MOTIONS.map((motion) => (
              <figure key={motion} className={styles.motion}>
                <Ieumi motion={motion} size={96} />
                <figcaption className={styles.caption}>{motion}</figcaption>
              </figure>
            ))}
          </div>
        </Section>

        <Section title="AppBar">
          <p className={styles.note}>뒤로 (S-12-1)</p>
          <div className={styles.surface}>
            <AppBar title="준비" onBack={noop} />
          </div>
          <p className={styles.note}>닫기 (S-12-0)</p>
          <div className={styles.surface}>
            <AppBar title="내 걸음 만들기" onClose={noop} />
          </div>
        </Section>

        <Section title="InsoleC4 · InsoleMap (상태 그림)">
          <div className={styles.chips}>
            {INSOLE_STATES.map((state) => (
              <Button
                key={state}
                size="medium"
                variant={state === insoleState ? 'primary' : 'secondary'}
                onClick={() => setInsoleState(state)}
              >
                {state}
              </Button>
            ))}
          </div>
          <InsoleMap state={insoleState} />
          <p className={styles.note}>InsoleC4 한 짝씩 (12가지)</p>
          <div className={styles.insoleGrid}>
            {['left', 'right'].map((side) =>
              INSOLE_STATES.map((state) => (
                <figure key={`${side}-${state}`} className={styles.motion}>
                  <InsoleC4 side={side} state={state} />
                  <figcaption className={styles.caption}>
                    {side} · {state}
                  </figcaption>
                </figure>
              )),
            )}
          </div>
        </Section>

        <Section title="InsoleMap (눌림 강도)">
          <Card>
            <h3 className={styles.cardTitle}>발에 실린 힘</h3>
            <p className={styles.note}>각 발의 3곳을 5단계로 표시해요.</p>
            <InsoleMap pressure={PRESSURE_SAMPLE} />
          </Card>
        </Section>

        <Section title="StepProgress">
          <StepProgress
            label="측정 중"
            valueText={`${progress}/20걸음`}
            value={progress}
            max={20}
          />
          <div className={styles.chips}>
            <Button
              size="medium"
              variant="secondary"
              onClick={() => setProgress(Math.max(progress - 4, 0))}
            >
              -4
            </Button>
            <Button
              size="medium"
              variant="secondary"
              onClick={() => setProgress(Math.min(progress + 4, 20))}
            >
              +4
            </Button>
          </div>
        </Section>

        <Section title="Toggle · SettingsRow">
          <div className={styles.row}>
            <Toggle checked={false} aria-label="꺼짐 예시" />
            <Toggle checked aria-label="켜짐 예시" />
            <Toggle
              checked={toggleOn}
              onChange={setToggleOn}
              aria-label="눌러 보기"
            />
          </div>
          <SettingsRow
            title="걸음 수"
            description="가족에게 주간 합계만 보여요"
            checked={rowOn}
            onChange={setRowOn}
          />
        </Section>

        <Section title="BottomSheet">
          <Button variant="secondary" onClick={() => setSheetOpen(true)}>
            시트 열기
          </Button>
        </Section>

        <Section title="ModalDialog">
          <p className={styles.note}>
            되돌릴 수 없는 동작 전에 묻는 확인 창입니다. [취소]에 먼저 초점이
            갑니다.
          </p>
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            확인 창 열기
          </Button>
          <div className={styles.chips}>
            <Button size="medium" variant="neutral">
              neutral (취소)
            </Button>
          </div>
        </Section>

        <Section title="BottomActions">
          <p className={styles.note}>화면 아래에 고정된 버튼을 바꿔 봅니다.</p>
          <div className={styles.chips}>
            <Button
              size="medium"
              variant={actionLayout === 'stack' ? 'primary' : 'secondary'}
              onClick={() => setActionLayout('stack')}
            >
              세로 (stack)
            </Button>
            <Button
              size="medium"
              variant={actionLayout === 'row' ? 'primary' : 'secondary'}
              onClick={() => setActionLayout('row')}
            >
              가로 (row)
            </Button>
            <Button
              size="medium"
              variant="ghost"
              onClick={() => setActionCount(actionCount === 2 ? 1 : 2)}
            >
              버튼 {actionCount === 2 ? '1개로' : '2개로'}
            </Button>
          </div>
        </Section>
      </main>

      <BottomActions layout={actionLayout}>
        <Button variant="primary">주요 동작</Button>
        {actionCount === 2 && <Button variant="secondary">보조 동작</Button>}
      </BottomActions>
      <ModalDialog
        open={modalOpen}
        title="내 기록을 모두 지울까요?"
        description={'기록과 평소 걸음 기준이\n모두 지워지고 되돌릴 수 없어요'}
        confirmLabel="지우기"
        onConfirm={() => setModalOpen(false)}
        onCancel={() => setModalOpen(false)}
      />
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="어느 날과 비교할까요?"
      >
        <p className={styles.note}>
          내용 자리입니다. 각 화면에서 채웁니다. 바깥을 누르거나 Esc를 누르면
          닫힙니다.
        </p>
      </BottomSheet>
    </HeroGradient>
  );
}

export default ComponentsPage;
