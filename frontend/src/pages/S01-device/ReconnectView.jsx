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
const STATUS_MIN_MS = 400;
const INSOLES = [
  { side: 'left', deviceName: 'INSOLE-L' },
  { side: 'right', deviceName: 'INSOLE-R' },
];

export default function ReconnectView({
  initialPhase = 'intro',
  continueToMyWalk = false,
  autoReconnect = true,
}) {
  const navigate = useNavigate();
  const feet = useBleDevice();
  const [phase, setPhase] = useState(initialPhase);
  const [leaving, setLeaving] = useState(false);
  const [refreshing, setRefreshing] = useState(() => ({
    left: autoReconnect && initialPhase !== 'intro',
    right: autoReconnect && initialPhase !== 'intro',
  }));

  useEffect(() => {
    if (phase === 'intro' || !autoReconnect) return undefined;
    // 다시 연결은 현재 GATT도 실제로 끊고 같은 기기로 새 연결을 엽니다.
    let active = true;
    const timers = [];
    for (const { side } of INSOLES) {
      const startedAt = Date.now();
      deviceConnection.reconnect(side, { force: true }).finally(() => {
        if (!active) return;
        const wait = Math.max(0, STATUS_MIN_MS - (Date.now() - startedAt));
        timers.push(window.setTimeout(() => {
          if (active) setRefreshing((current) => ({ ...current, [side]: false }));
        }, wait));
      });
    }
    return () => {
      active = false;
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [phase, autoReconnect]);

  useEffect(() => {
    if (phase !== 'intro') return undefined;
    const timer = window.setTimeout(() => {
      if (autoReconnect) setRefreshing({ left: true, right: true });
      setPhase('searching');
    }, INTRO_MS);
    return () => window.clearTimeout(timer);
  }, [phase, autoReconnect]);

  const done = INSOLES.every(({ side }) =>
    !refreshing[side] && feet[side].status === 'connected');
  const choosing = INSOLES.some(({ side }) =>
    refreshing[side] || ['connecting', 'reconnecting'].includes(feet[side].status));
  const motion = leaving ? null : phase === 'intro' ? 'greet' : done ? 'dance-rhythm' : 'loading';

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
    if (feet[side].status === 'connected') return;
    if (choosing) return;
    deviceConnection.connect(side);
  }

  return (
    <main
      className={`${styles.screen} ${leaving ? styles.leaving : ''}`}
      data-phase={done ? 'done' : phase}
      data-onboarding={continueToMyWalk || undefined}
    >
      <div className={styles.content}>
        <div className={styles.character}>
          <IeumiSwitch
            className={styles.characterMotion}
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
              <ul
                className={styles.list}
                aria-live="polite"
                aria-label="인솔 연결 상태"
              >
                {INSOLES.map((insole) => {
                  const foot = feet[insole.side];
                  const connected =
                    foot.status === 'connected' && !refreshing[insole.side];
                  const connecting =
                    refreshing[insole.side] ||
                    ['connecting', 'reconnecting'].includes(foot.status);
                  return (
                    <li
                      key={insole.side}
                      className={styles.row}
                      data-shown="true"
                    >
                      <img
                        src={connected ? connectedIcon : searchingIcon}
                        alt=""
                        width="40"
                        height="40"
                      />
                      <div className={styles.name}>
                        <strong>
                          {insole.side === 'left' ? '왼발 인솔' : '오른발 인솔'}
                        </strong>
                        <span>{foot.deviceName ?? insole.deviceName}</span>
                      </div>
                      {connected ? (
                        <span
                          className={`${styles.tag} ${styles.connectedTag}`}
                        >
                          연결됨
                        </span>
                      ) : (
                        <button
                          type="button"
                          className={`${styles.tag} ${styles.searchingTag}`}
                          disabled={choosing}
                          onClick={() => select(insole.side)}
                          aria-label={`${insole.side === 'left' ? '왼발' : '오른발'} 인솔 연결`}
                        >
                          {connecting ||
                          (autoReconnect &&
                            foot.status === 'idle' &&
                            phase === 'searching')
                            ? '연결 중…'
                            : '연결하기'}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Card>
          </>
        )}
      </div>
      {phase !== 'intro' && (
        <BottomActions>
          <Button
            disabled={continueToMyWalk && (!done || leaving)}
            onClick={() => setLeaving(true)}
          >
            {continueToMyWalk ? '내 걸음 만들기' : '기기로 돌아가기'}
          </Button>
          {continueToMyWalk && (
            <Button
              variant="ghost"
              size="medium"
              disabled={leaving}
              onClick={() => navigate(ROUTES.WALK, { replace: true })}
            >
              홈으로
            </Button>
          )}
        </BottomActions>
      )}
    </main>
  );
}
