import { useNavigate } from 'react-router';
import { restoreWalkRecords } from '../../api/index.js';
import { ROUTES } from '../../app/routes.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import HeroGradient from '../../components/HeroGradient.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import { hasSensorSource, saveMyWalkFromInsole } from '../../sensor/insole.js';
import { useReveal } from './useReveal.js';
import styles from './DoneView.module.css';

// 완료 (state=done, Figma 하이파이 UI "S-12-5 완료")
// 이음이와 완료 문구를 함께 보여 주고, 아래에 [확인] 버튼이 나타납니다.
// [확인]을 누르면 걸음 첫 화면(/walk)으로 갑니다.
// 깔창이 연결돼 있으면 걸은 기록을 먼저 보내 내 걸음을 저장하고(API-10), 저장된 값으로 요약을 보여 줍니다.

const TITLE_MS = 300;
const BUTTON_MS = 1600;

function DoneView() {
  const navigate = useNavigate();
  const { revealClass } = useReveal([TITLE_MS, BUTTON_MS]);

  return (
    <HeroGradient variant="ambient-light">
      <main className={styles.screen}>
        <div className={styles.completion}>
          <div className={styles.character}>
            <Ieumi motion="bounce" size={278} />
          </div>
          <h1 className={`${styles.title} ${revealClass(1)}`}>
            내 걸음이 만들어졌어요
          </h1>
        </div>

        <BottomActions>
          <Button
            className={`${styles.confirm} ${revealClass(2)}`}
            onClick={() => {
              restoreWalkRecords();
              navigate(ROUTES.WALK);
            }}
          >
            확인
          </Button>
        </BottomActions>
      </main>
    </HeroGradient>
  );
}

export default DoneView;
