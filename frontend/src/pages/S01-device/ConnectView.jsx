import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getInsolePairing } from '../../api/index.js';
import { ROUTES } from '../../app/routes.js';
import connectedIcon from '../../assets/icons/insole-connected.svg';
import searchingIcon from '../../assets/icons/insole-searching.svg';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import IeumiSwitch from '../../components/IeumiSwitch.jsx';
import { connectInsole, hasSensorSource } from '../../sensor/insole.js';
import { useInsole } from '../../sensor/useInsole.js';
import styles from './ConnectView.module.css';

// 연결 전 (state=S-01c-1, Figma 프로토타입 "S-01c")
// 이음이 모션은 지금 동작을 끝까지 마치고(선 자세) 다음 모션으로 넘어갑니다 (IeumiSwitch).
// 1) 시작: 인사하는 이음이 + "연결을 시작할게요" (2초가 지나고 인사 한 번을 마치면 찾기로)
// 2) 찾기: 로딩 중 이음이 + Figma 안내 문구, 왼발 → 오른발 깔창 줄이 차례로 나타남
//    찾는 중인 깔창은 "찾는 중" 뒤의 점이 하나씩 나타나기를 3번 반복한 뒤 연결됨으로 바뀜
// 3) 양발 연결됨: 이음이가 다시 춤추고 [양발 연결하기]가 버건디로 켜짐
// 4) 누르면 이음이만 남기고 나머지가 사라지고, 이음이가 춤을 마치고 서면 S-12-0으로
// 센서가 없으면(VITE_SENSOR_SOURCE 없음) 시간이 지나면 연결된 것으로 보여 줍니다.
// 센서가 있으면(지금은 데모 재생) 찾기 단계에서 연결을 시작하고, 측정값이 들어온 발만 연결됨으로 바꿉니다.

const INTRO_MS = 2000; // 시작 문구를 보여 주는 최소 시간 (춤 한 번을 마치면 찾기로 넘어감)
const ROW_GAP_MS = 600; // 깔창 줄이 하나씩 나타나는 간격
const DOT_MS = 400; // 점 하나가 더 나타나는 간격
const DOT_ROUNDS = 3; // 점 . → .. → ... 반복 횟수
const DOT_STEPS = DOT_ROUNDS * 3; // 점이 바뀌는 횟수

const SIDE_LABEL = { left: '왼발 인솔', right: '오른발 인솔' };
const ICON = { connected: connectedIcon, searching: searchingIcon };

// 점 1~3개를 DOT_ROUNDS번 반복하고, 마지막 점 세 개를 보여 준 뒤 onDone(side)를 부릅니다.
function SearchingDots({ side, onDone }) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const timer = setTimeout(
      () => (step < DOT_STEPS - 1 ? setStep(step + 1) : onDone(side)),
      DOT_MS,
    );
    return () => clearTimeout(timer);
  }, [step, side, onDone]);

  const count = (step % 3) + 1;
  return (
    <span className={styles.dots} aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span key={i} className={i < count ? styles.dotOn : styles.dotOff}>
          .
        </span>
      ))}
    </span>
  );
}

function ConnectView() {
  const navigate = useNavigate();
  const [introDone, setIntroDone] = useState(false); // 시작 시간이 지났는지
  const [phase, setPhase] = useState('intro'); // 'intro' | 'pairing' (이음이가 로딩 중으로 바뀌면 찾기)
  const [insoles, setInsoles] = useState([]);
  const [shownRows, setShownRows] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const insole = useInsole();
  const sensor = hasSensorSource();

  useEffect(() => {
    let alive = true;
    getInsolePairing().then((data) => {
      if (alive) setInsoles(data.insoles);
    });
    const timer = setTimeout(() => setIntroDone(true), INTRO_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  // 찾기 단계: 깔창 줄을 하나씩 보여 줍니다.
  useEffect(() => {
    if (phase !== 'pairing' || shownRows >= insoles.length) return undefined;
    const timer = setTimeout(() => setShownRows((n) => n + 1), ROW_GAP_MS);
    return () => clearTimeout(timer);
  }, [phase, shownRows, insoles.length]);

  const markConnected = useCallback((side) => {
    setInsoles((list) =>
      list.map((item) =>
        item.side === side ? { ...item, status: 'connected' } : item,
      ),
    );
  }, []);

  // 다음 화면(S-12-0)으로: 글자·카드·버튼을 흐리게 하고,
  // 이음이가 춤을 마치고 선 자세가 되면(onStand) 이동합니다.
  const leave = () => setLeaving(true);

  // 점 애니메이션이 끝났고, 센서가 있으면 그 발의 측정값도 들어왔을 때 연결됨
  const shown = insoles.map((item) => ({
    ...item,
    status:
      item.status === 'connected' && (!sensor || insole.sides[item.side]?.connected)
        ? 'connected'
        : 'searching',
  }));
  const allConnected =
    shown.length > 0 && shown.every((item) => item.status === 'connected');
  // 이음이: 시작(인사) → 찾기(로딩 중) → 양발 연결(춤) → 떠날 때 선 자세로 멈춤
  let motion = 'greet';
  if (leaving) motion = null;
  else if (allConnected) motion = 'dance-rhythm';
  else if (introDone) motion = 'loading';

  return (
    <main className={`${styles.screen} ${leaving ? styles.leaving : ''}`}>
      <div className={styles.character}>
        <IeumiSwitch
          motion={motion}
          size={230}
          onChange={(next) => next === 'loading' && setPhase('pairing')}
          // replace: 연결 전 화면을 방문 기록에서 S-12-0으로 바꿔 둡니다 (뒤로 가기로 연결 전 화면이 다시 뜨지 않게).
          // returnTo: S-12에서 닫기(X)를 누르면 연결 전 화면 대신 기기 화면으로 돌아갑니다.
          onStand={() =>
            navigate(ROUTES.MY_WALK, {
              replace: true,
              state: { returnTo: ROUTES.DEVICE },
            })
          }
        />
        {/* 다음 화면(S-12-0) 이음이를 미리 불러 둡니다. 넘어갔을 때 비거나 깜빡이지 않게 */}
        {leaving && (
          <div className={styles.preload} aria-hidden="true">
            <Ieumi motion="alternate-lift" size={230} paused />
          </div>
        )}
      </div>

      {phase === 'intro' ? (
        <h1 className={`${styles.title} ${styles.intro}`}>연결을 시작할게요</h1>
      ) : (
        <>
          <div className={`${styles.heading} ${styles.fadeIn}`}>
            <h1 className={styles.title}>인솔을 연결해 주세요</h1>
            <p className={styles.body}>
              인솔 전원을 켜고, 휴대폰 블루투스를
              <br />켠 다음 아래 버튼을 눌러 주세요.
            </p>
          </div>

          <Card className={`${styles.card} ${styles.fadeIn}`}>
            <ul className={styles.list}>
              {shown.map(({ side, deviceName, status }, index) => (
                <li
                  key={side}
                  className={`${styles.row} ${index < shownRows ? styles.rowShown : ''}`}
                >
                  <img className={styles.icon} src={ICON[status]} alt="" />
                  <div className={styles.name}>
                    <p className={styles.side}>{SIDE_LABEL[side]}</p>
                    <p className={styles.device}>{deviceName}</p>
                  </div>
                  {status === 'connected' ? (
                    <span className={`${styles.tag} ${styles.tagConnected}`}>
                      연결됨
                    </span>
                  ) : (
                    <span
                      className={`${styles.tag} ${styles.tagSearching}`}
                      aria-label="찾는 중"
                    >
                      찾는 중
                      {index < shownRows && (
                        <SearchingDots side={side} onDone={markConnected} />
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          <BottomActions>
            <Button
              className={styles.connectButton}
              onClick={leave}
              disabled={!allConnected}
            >
              양발 연결하기
            </Button>
          </BottomActions>
        </>
      )}
    </main>
  );
}

export default ConnectView;
