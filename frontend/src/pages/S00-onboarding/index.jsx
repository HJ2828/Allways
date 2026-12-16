import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { ONBOARDING_CONNECTION_STATE, ROUTES } from '../../app/routes.js';
import backIcon from '../../assets/icons/back.svg';
import greeting from '../../assets/onboarding/03-greet.mov?url';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import { useScreenState } from '../../hooks/useScreenState.js';
import {
  AnalysisExample,
  Features,
  InsoleProduct,
  UseGuide,
} from './OnboardingContent.jsx';
import styles from './Onboarding.module.css';

const STEPS = [
  { state: 'default', title: ['안녕하세요,', '이음이에요!'] },
  {
    state: 'product',
    title: ['오늘도 함께', '걸어요'],
    description: ['걸음 수와 발에 실린 힘,', '발을 디디는 시간을 기록해요.'],
    Content: InsoleProduct,
  },
  {
    state: 'guide',
    title: ['신발에 넣고,', '연결해요'],
    description: ['인솔을 연결하고', '평소처럼 걸어보세요.'],
    Content: UseGuide,
  },
  {
    state: 'analysis',
    title: ['내 걸음의 변화를', '알아보세요'],
    description: [
      '오늘의 기록부터 날짜별 변화까지',
      '내 걸음을 비교해 보세요.',
    ],
    Content: AnalysisExample,
  },
  {
    state: 'features',
    title: ['걸음에서 시작되는', '더 편안한 일상'],
    description: [
      '발동작 게임부터 귀가 준비까지',
      '나의 일상을 함께 이어가요.',
    ],
    Content: Features,
  },
];

function Greeting() {
  return (
    <>
      <div className={styles.greeting}>
        <Ieumi motion="greet" hevcSource={greeting} size={320} />
      </div>
      <div className={styles.intro}>
        <h2>
          오늘의 걸음,
          <br />더 즐거운 일상
        </h2>
        <p>
          나의 걸음을 알아가고,
          <br />더 즐거운 일상을 함께 만들어가요.
        </p>
      </div>
    </>
  );
}

export default function OnboardingPage() {
  const navigate = useNavigate();
  const state = useScreenState();
  const titleRef = useRef(null);
  const contentRef = useRef(null);
  const active = Math.max(
    0,
    STEPS.findIndex((step) => step.state === state),
  );
  const { title, description, Content = Greeting } = STEPS[active];
  const isLast = active === STEPS.length - 1;

  useEffect(() => {
    window.scrollTo(0, 0);
    contentRef.current?.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, [active]);

  function goToStep(index) {
    const { state: target } = STEPS[index];
    navigate(
      {
        pathname: ROUTES.ONBOARDING,
        search: target === 'default' ? '' : `?state=${target}`,
      },
      { replace: true },
    );
  }

  function openConnection() {
    navigate(
      {
        pathname: ROUTES.DEVICE,
        search: `?state=${ONBOARDING_CONNECTION_STATE}`,
      },
      { replace: true },
    );
  }

  return (
    <div className={styles.frame}>
      <HeroGradient variant="morning-light">
        <div className={styles.screen}>
          <header className={styles.header}>
            {active > 0 && (
              <Button
                variant="ghost"
                size="medium"
                className={styles.back}
                aria-label="뒤로 가기"
                onClick={() => goToStep(active - 1)}
              >
                <img src={backIcon} alt="" />
              </Button>
            )}
            <span className={styles.wordmark}>ALLWays</span>
            {!isLast && (
              <Button
                variant="ghost"
                size="medium"
                className={styles.skip}
                onClick={openConnection}
              >
                건너뛰기
              </Button>
            )}
          </header>

          <main ref={contentRef} className={styles.main} aria-labelledby="onboarding-title">
            <div className={styles.message}>
              <h1 id="onboarding-title" ref={titleRef} tabIndex={-1}>
                {title[0]}
                <br />
                {title[1]}
              </h1>
              {description && (
                <p>
                  {description[0]}
                  <br />
                  {description[1]}
                </p>
              )}
            </div>
            <Content />
          </main>

          <footer className={styles.footer}>
            <div
              className={styles.progress}
              role="img"
              aria-label={`${STEPS.length}단계 중 ${active + 1}단계`}
            >
              {STEPS.map((step, index) => (
                <span key={step.state} data-current={index === active} />
              ))}
            </div>
            <Button
              onClick={isLast ? openConnection : () => goToStep(active + 1)}
            >
              {isLast ? '체험 시작' : '다음'}
            </Button>
          </footer>
        </div>
      </HeroGradient>
    </div>
  );
}
