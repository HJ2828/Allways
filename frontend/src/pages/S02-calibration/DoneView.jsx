import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import { useReveal } from './useReveal.js';
import styles from './DoneView.module.css';

const REVEAL_TIMES = [300, 900, 1600];

export default function DoneView({ outcome }) {
  const navigate = useNavigate();
  const { revealClass } = useReveal(REVEAL_TIMES);
  const saved = outcome === 'saved';

  return (
    <main className={styles.screen}>
      <div className={styles.character}>
        <Ieumi motion={saved ? 'bounce' : 'nod'} size={250} />
      </div>

      <h2 className={`${styles.title} ${revealClass(1)}`} data-trial={!saved}>
        {saved ? '센서 보정이 끝났어요' : '시험 모드라 저장하지 않았어요'}
      </h2>

      {saved && (
        <Card className={`${styles.card} ${revealClass(2)}`}>
          <h3 className={styles.saved}>보정값 저장</h3>
        </Card>
      )}

      <BottomActions>
        <Button
          className={`${styles.reveal} ${revealClass(3)}`}
          onClick={() => navigate(ROUTES.WALK)}
        >
          걸음 보기
        </Button>
        <Button
          variant="ghost"
          size="medium"
          className={`${styles.reveal} ${revealClass(3)}`}
          onClick={() => navigate(ROUTES.DEVICE)}
        >
          기기로
        </Button>
      </BottomActions>
    </main>
  );
}
