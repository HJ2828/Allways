import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getMyWalkPrepareChecks } from '../../api/index.js';
import { ROUTES } from '../../app/routes.js';
import photo from '../../assets/my-walk/prepare-standing.jpg';
import checkIcon from '../../assets/icons/check-good.svg';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import StepHeader from './StepHeader.jsx';
import { useReveal } from './useReveal.js';
import styles from './PrepareView.module.css';

// 1단계 준비 (state=prepare, Figma 프로토타입 "S-12-1 준비")
// 단계 막대는 바로 보이고, 제목 → 사진 → 확인 카드가 차례로 나타납니다.
// 카드가 나타나면 항목마다 체크 표시와 결과가 하나씩 뜨고, 셋 다 뜨면 [다음]이 켜집니다.
// 실제 연결·센서 확인은 이번 범위가 아니라서 시간이 지나면 정상으로 보여 줍니다.

const TITLE_MS = 300;
const PHOTO_MS = 900;
const CARD_MS = 1500;
const FIRST_CHECK_MS = 2300; // 첫 항목 체크
const CHECK_GAP_MS = 800; // 항목 사이 간격

function PrepareView() {
  const navigate = useNavigate();
  const [checks, setChecks] = useState([]);
  const [checked, setChecked] = useState(0); // 체크 표시가 뜬 항목 수
  const { revealClass } = useReveal([TITLE_MS, PHOTO_MS, CARD_MS]);

  useEffect(() => {
    let alive = true;
    getMyWalkPrepareChecks().then((data) => {
      if (alive) setChecks(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  // 항목마다 체크 표시를 하나씩
  useEffect(() => {
    if (checks.length === 0 || checked >= checks.length) return undefined;
    const wait = checked === 0 ? FIRST_CHECK_MS : CHECK_GAP_MS;
    const timer = setTimeout(() => setChecked((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [checks.length, checked]);

  const allChecked = checks.length > 0 && checked >= checks.length;

  return (
    <main className={styles.screen}>
      <StepHeader
        step={1}
        name="준비"
        onBack={() => navigate(ROUTES.MY_WALK)}
      />

      <h2 className={`${styles.title} ${revealClass(1)}`}>
        인솔을 넣은 신발을 신고
        <br />
        편하게 서 주세요.
      </h2>

      <img
        className={`${styles.photo} ${revealClass(2)}`}
        src={photo}
        alt="인솔을 넣은 신발을 신고 편하게 서 있는 모습"
      />

      <Card className={`${styles.card} ${revealClass(3)}`}>
        <ul className={styles.list}>
          {checks.map(({ id, label, resultText }, index) => {
            const done = index < checked;
            return (
              <li key={id} className={styles.row}>
                <span className={styles.iconSlot}>
                  <img
                    className={`${styles.check} ${done ? styles.on : ''}`}
                    src={checkIcon}
                    alt=""
                  />
                </span>
                <span className={styles.label}>{label}</span>
                <span className={`${styles.result} ${done ? styles.on : ''}`}>
                  {done ? resultText : ''}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <BottomActions>
        <Button
          className={styles.next}
          disabled={!allChecked}
          onClick={() => navigate(`${ROUTES.MY_WALK}?state=lift`)}
        >
          다음
        </Button>
      </BottomActions>
    </main>
  );
}

export default PrepareView;
