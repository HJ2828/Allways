import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import AppBar from '../../components/AppBar.jsx';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import styles from './StartView.module.css';
import { useReveal } from './useReveal.js';

// 시작 (state 없음, Figma 프로토타입 "S-12-0 내 걸음 만들기")
// S-01 연결 전에서 이음이가 동작을 마치고 선 자세로 넘어오면, 같은 선 자세로 S-01 자리(top 62)에서
// 제자리(top 57)로 위치만 옮긴 뒤 왼발 오른발 차례로 들었다 내리기(alternate-lift)를 시작합니다.
// (모든 이음이 모션의 첫 장면이 같은 선 자세라서, 같은 이음이가 자리만 옮긴 것처럼 보입니다.)
// 그다음 제목 → 안내 문구 → 단계 안내(1초 간격으로 한 단계씩)가 차례로 나타납니다.

const STEPS = [
  { title: '준비', desc: '신발을 신고 편하게 서기' },
  { title: '발 들기', desc: '한 발씩 3초' },
  { title: '두 발 서기', desc: '3초 + 확인 동작' },
  { title: '걷기', desc: '평소처럼 약 40걸음' },
];

const SETTLE_MS = 700; // 이음이가 S-01 자리에서 제자리로 옮겨 가는 시간 (그동안 선 자세)
const TITLE_MS = 600; // 제목이 나타나는 때
const BODY_MS = 1200; // 안내 문구가 나타나는 때
const FIRST_STEP_MS = 1800; // 단계 안내 카드와 1단계가 나타나는 때
const STEP_GAP_MS = 1000; // 단계 사이 간격

// 나타나는 순서: 1 제목, 2 안내 문구, 3~6 단계 1~4
const REVEAL_TIMES = [
  TITLE_MS,
  BODY_MS,
  ...STEPS.map((_, i) => FIRST_STEP_MS + STEP_GAP_MS * i),
];

// onLeave: 닫기(X)를 누르면 부름 (들어오기 직전 기기 화면으로 돌아감)
function StartView({ onLeave, title }) {
  const navigate = useNavigate();
  const [settled, setSettled] = useState(false); // 이음이가 제자리에 섰는지
  const { revealClass } = useReveal(REVEAL_TIMES);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <main className={styles.screen}>
      <AppBar onClose={onLeave} />

      <div className={styles.character}>
        <Ieumi motion="alternate-lift" size={230} paused={!settled} />
      </div>

      <h1 className={`${styles.title} ${revealClass(1)}`}>{title}</h1>
      <p className={`${styles.body} ${revealClass(2)}`}>
        평소 걷는 대로 걸으면 내 걸음을 기억해 둘게요.
        <br />
        2분 정도 걸려요.
      </p>

      <Card className={`${styles.card} ${revealClass(3)}`}>
        <ol className={styles.steps}>
          {STEPS.map(({ title, desc }, i) => (
            <li key={title} className={`${styles.step} ${revealClass(i + 3)}`}>
              <span className={styles.stepNo} aria-hidden="true">
                {i + 1}
              </span>
              <div>
                <p className={styles.stepTitle}>{title}</p>
                <p className={styles.stepDesc}>{desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <BottomActions>
        <Button onClick={() => navigate(`${ROUTES.MY_WALK}?state=prepare`)}>
          시작하기
        </Button>
      </BottomActions>
    </main>
  );
}

export default StartView;
