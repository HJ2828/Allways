import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { deviceConnection } from '../../ble/connectionCheck.js';
import { useBleDevice } from '../../hooks/useBleDevice.js';
import { ROUTES } from '../../app/routes.js';
import connectedIcon from '../../assets/icons/insole-connected.svg';
import searchingIcon from '../../assets/icons/insole-searching.svg';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import IeumiSwitch from '../../components/IeumiSwitch.jsx';
import styles from './ReconnectView.module.css';

const INTRO_MS = 2000;
const INSOLES = [
  { side: 'left', deviceName: 'INSOLE-L' },
  { side: 'right', deviceName: 'INSOLE-R' },
];

export default function ReconnectView({ initialPhase = 'intro', continueToMyWalk = false }) {
  const navigate = useNavigate();
  const feet = useBleDevice();
  const [phase, setPhase] = useState(initialPhase);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (phase !== 'intro') return undefined;
    const timer = window.setTimeout(() => setPhase('searching'), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const done = INSOLES.every(({ side }) => feet[side].status === 'connected');
  const choosing = INSOLES.some(({ side }) => feet[side].status === 'connecting');
  const motion = leaving ? null : done ? 'dance-rhythm' : phase !== 'intro' ? 'loading' : 'greet';

  function finishConnection() {
    if (!continueToMyWalk) {
      navigate(ROUTES.DEVICE, { replace: true });
      return;
    }
    const currentFeet = deviceConnection.getState();
    if (!INSOLES.every(({ side }) => currentFeet[side].status === 'connected')) {
      setLeaving(false);
      return;
    }
    navigate(ROUTES.MY_WALK, {
      replace: true,
      state: { returnTo: ROUTES.DEVICE },
    });
  }

  function select(side) {
    if (feet[side].status === 'connecting') return;
    if (choosing) return;
    if (feet[side].status === 'connected') deviceConnection.close(side);
    deviceConnection.connect(side);
  }

  return (
    <main
      className={`${styles.screen} ${leaving ? styles.leaving : ''}`}
      data-phase={done ? 'done' : phase}
    >
      <div className={styles.character}>
        <IeumiSwitch
          motion={motion}
          size={230}
          onStand={finishConnection}
        />
      </div>
      {phase === 'intro' ? (
        <div className={styles.intro} role="status">
          <h1 className={styles.title}>연결을 시작할게요</h1>
          <span className={styles.spinner} aria-hidden="true" />
        </div>
      ) : (
        <>
          <div className={styles.heading}>
            <h1 className={styles.title}>인솔을 연결해 주세요</h1>
            <p className={styles.body}>
              인솔 전원을 켜고, 휴대폰 블루투스를
              <br />켠 다음 아래 버튼을 눌러 주세요.
            </p>
          </div>
          <Card className={styles.card}>
            <ul className={styles.list} aria-live="polite" aria-label="인솔 연결 상태">
              {INSOLES.map((insole) => {
                const foot = feet[insole.side];
                const connected = foot.status === 'connected';
                return (
                  <li
                    key={insole.side}
                    className={styles.row}
                    data-shown="true"
                  >
                    <img src={connected ? connectedIcon : searchingIcon} alt="" width="40" height="40" />
                    <div className={styles.name}>
                      <strong>{insole.side === 'left' ? '왼발 인솔' : '오른발 인솔'}</strong>
                      <span>{foot.deviceName ?? insole.deviceName}</span>
                      {foot.error && <span role="alert">{foot.error}</span>}
                    </div>
                    <button
                      type="button"
                      className={`${styles.tag} ${connected ? '' : styles.searchingTag}`}
                      disabled={choosing || (continueToMyWalk && leaving)}
                      onClick={() => select(insole.side)}
                      aria-label={`${insole.side === 'left' ? '왼발' : '오른발'} 인솔 ${connected ? '다시 연결' : '연결'}`}
                    >
                      {connected ? '연결됨' : foot.status === 'connecting' ? '찾는 중' : '연결하기'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          <BottomActions>
            <Button
              disabled={continueToMyWalk && (!done || leaving)}
              onClick={() => setLeaving(true)}
            >
              {continueToMyWalk ? '내 걸음 만들기' : '기기로 돌아가기'}
            </Button>
          </BottomActions>
        </>
      )}
    </main>
  );
}
