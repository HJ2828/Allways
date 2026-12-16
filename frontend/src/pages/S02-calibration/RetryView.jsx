import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import pageStyles from './CalibrationPage.module.css';
import styles from './RetryView.module.css';

// 동작 다시 확인 (state=retry, Figma "S-02-CS01 · 동작 다시 확인")
// 측정을 마치지 못한 동작만 다시 진행합니다.
const MESSAGES = {
  connection: '양쪽 인솔을 모두 연결해 주세요.',
  samples: '양쪽 인솔의 값을 충분히 받지 못했어요.',
  motion: '타이머가 끝날 때까지 자세를 유지해 주세요.',
  load: '두 발로 편하게 서서 양발에 체중을 실어 주세요.',
};

function RetryView({ reason, onRetry }) {
  const navigate = useNavigate();

  return (
    <main className={pageStyles.content}>
      <div className={pageStyles.heading}>
        <h2 className={pageStyles.title}>한 번 더 확인해 볼까요?</h2>
        <p className={pageStyles.lead}>{MESSAGES[reason]}</p>
      </div>

      <div className={`${pageStyles.character} ${styles.character}`}>
        <Ieumi motion="look-around" size={160} />
      </div>

      <Card className={styles.card}>
        <h3 className={styles.cardTitle}>센서 반응 확인 필요</h3>
        <p className={pageStyles.rowDetail}>
          의자나 벽을 잡고 해당 동작만 다시 시도해요.
        </p>
      </Card>

      <BottomActions>
        <Button onClick={onRetry}>다시 하기</Button>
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

export default RetryView;
