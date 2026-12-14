import { useNavigate } from 'react-router';
import { ROUTES } from '../../app/routes.js';
import { liveApiEnabled } from '../../api/transport.js';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import styles from './ChangePage.module.css';

// S-04b 비교할 날 없음: 비교할 수 있는 이전 날이 하나도 없을 때 변화 탭 첫 화면 대신 바로 보입니다.
// [오늘의 걸음 보기] → S-04e-2 걸음 모으는 중 (요청에 따라 연결. 화면 흐름도 v2.5는 S-03a 오늘의 걸음)
function EmptyView({ data, insufficient = false }) {
  const navigate = useNavigate();
  return (
    <>
      <div className={`${styles.hero} ${styles.emptyHero}`}>
        <Ieumi motion="nod" size={120} />
        <h2 className={styles.heroTitle}>
          {insufficient
            ? '걸음이 모자라 비교할 수 없어요'
            : '아직 비교할 이전 걸음이 없어요'}
        </h2>
        <p className={styles.heroCopy}>
          오늘 걸음이 쌓이면 내일부터 달라진 점을 알려 드릴게요.
        </p>
      </div>

      {data?.requiredSteps != null && (
        <Card>
          <p className={styles.emptyGuide}>
            좌우 각 {data.requiredSteps}걸음 넘게 걸은 날이 비교할 수 있는 날이
            돼요.
          </p>
        </Card>
      )}

      <BottomActions>
        <Button
          onClick={() =>
            navigate(
              liveApiEnabled ? ROUTES.WALK : `${ROUTES.CHANGE}?state=S-04e-2`,
            )
          }
        >
          오늘의 걸음 보기
        </Button>
      </BottomActions>
    </>
  );
}

export default EmptyView;
