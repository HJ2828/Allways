import { useNavigate, useSearchParams } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import LoadError from './LoadError.jsx';
import { STEP_ORDER } from './steps.js';
import { useReveal } from './useReveal.js';
import styles from './IntroView.module.css';

// 보정 안내 첫 화면 (state=default)
// 문구는 Figma "S-02 · 센서 보정" 그대로, 화면 구성은 S-12 "내 걸음 만들기" 첫 화면을 따릅니다 (팀장 결정).
// 이음이 → 제목 → 안내 문구 → 단계 안내(1초 간격으로 한 단계씩)가 차례로 나타납니다.
// status: 'loading' | 'ready' | 'error' / data: { overview: CalibrationOverviewRow[] }
// onRetry: 단계 안내를 받지 못했을 때 "다시 시도"

const TITLE_MS = 600; // 제목이 나타나는 때
const BODY_MS = 1200; // 안내 문구가 나타나는 때
const FIRST_STEP_MS = 1800; // 단계 안내 카드와 1단계가 나타나는 때
const STEP_GAP_MS = 1000; // 단계 사이 간격
const STEP_COUNT = 3; // 보정 단계 수 (발 들기 · 두 발 서기 · 센서 반응 확인)

// 나타나는 순서: 1 제목, 2 안내 문구, 3~5 단계 1~3
const REVEAL_TIMES = [
  TITLE_MS,
  BODY_MS,
  ...Array.from(
    { length: STEP_COUNT },
    (_, i) => FIRST_STEP_MS + STEP_GAP_MS * i,
  ),
];

function IntroView({ status, data, onRetry }) {
  const navigate = useNavigate();
  const [, setSearchParams] = useSearchParams();
  const { revealClass } = useReveal(REVEAL_TIMES);

  return (
    <main className={styles.screen}>
      <div className={styles.character}>
        <Ieumi motion="alternate-lift" size={230} />
      </div>

      <h2 className={`${styles.title} ${revealClass(1)}`}>
        인솔 센서를 확인해요
      </h2>
      <p className={`${styles.body} ${revealClass(2)}`}>
        발을 들고 서는 동작으로 센서의 기준을 맞춰요.
      </p>

      {status === 'ready' && (
        <Card className={`${styles.card} ${revealClass(3)}`}>
          <ol className={styles.steps}>
            {data.overview.map((row, i) => (
              <li
                key={row.title}
                className={`${styles.step} ${revealClass(i + 3)}`}
              >
                <span className={styles.stepNo} aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <p className={styles.stepTitle}>{row.title}</p>
                  <p className={styles.stepDesc}>{row.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {status === 'error' && (
        <div className={styles.error}>
          <LoadError onRetry={onRetry} />
        </div>
      )}

      <BottomActions>
        <Button onClick={() => setSearchParams({ state: STEP_ORDER[0] })}>
          보정 시작
        </Button>
        <Button
          variant="ghost"
          size="medium"
          onClick={() => navigate(ROUTES.DEVICE)}
        >
          기기로
        </Button>
      </BottomActions>
    </main>
  );
}

export default IntroView;
