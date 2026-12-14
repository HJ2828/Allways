import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getInsolePairing } from '../../api/index.js';
import { ROUTES } from '../../app/routes.js';
import connectedIcon from '../../assets/icons/insole-connected.svg';
import searchingIcon from '../../assets/icons/insole-searching.svg';
import BottomActions from '../../components/BottomActions.jsx';
import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import IeumiSwitch from '../../components/IeumiSwitch.jsx';
import { SearchingDots } from './ConnectView.jsx';
import styles from './ReconnectView.module.css';

// 기존 연결 화면의 모션 종료 대기·행 등장·연결 점 애니메이션을 재사용합니다.
const INTRO_MS = 2000;
const ROW_GAP_MS = 600;

export default function ReconnectView({ initialPhase = 'intro' }) {
  const navigate = useNavigate();
  const [phase, setPhase] = useState(initialPhase);
  const [shownRows, setShownRows] = useState(initialPhase === 'done' ? 2 : 0);
  const [leaving, setLeaving] = useState(false);
  const [result, setResult] = useState({ status: 'loading', insoles: [] });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    getInsolePairing()
      .then((data) => {
        if (active)
          setResult({
            status: 'ready',
            insoles:
              initialPhase === 'done'
                ? data.insoles.map((insole) => ({
                    ...insole,
                    status: 'connected',
                  }))
                : data.insoles,
          });
      })
      .catch(() => {
        if (active) setResult({ status: 'error', insoles: [] });
      });
    return () => {
      active = false;
    };
  }, [retry, initialPhase]);

  useEffect(() => {
    if (result.status !== 'ready' || phase !== 'intro') return;
    const timer = window.setTimeout(() => setPhase('searching'), INTRO_MS);
    return () => window.clearTimeout(timer);
  }, [phase, result.status]);

  useEffect(() => {
    if (
      result.status !== 'ready' ||
      phase !== 'searching' ||
      shownRows >= result.insoles.length
    )
      return;
    const timer = window.setTimeout(
      () => setShownRows((count) => count + 1),
      ROW_GAP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [phase, shownRows, result.status, result.insoles.length]);

  const markConnected = useCallback((side) => {
    setResult((current) => ({
      ...current,
      insoles: current.insoles.map((insole) =>
        insole.side === side ? { ...insole, status: 'connected' } : insole,
      ),
    }));
  }, []);

  const allConnected =
    result.status === 'ready' &&
    result.insoles.length > 0 &&
    result.insoles.every((insole) => insole.status === 'connected');
  const done = phase === 'done' || (phase === 'searching' && allConnected);
  const motion = leaving
    ? null
    : done
      ? 'dance-rhythm'
      : phase !== 'intro'
        ? 'loading'
        : 'greet';

  return (
    <main
      className={`${styles.screen} ${leaving ? styles.leaving : ''}`}
      data-phase={done ? 'done' : phase}
    >
      <div className={styles.character}>
        <IeumiSwitch
          motion={motion}
          size={230}
          onStand={() => navigate(ROUTES.DEVICE, { replace: true })}
        />
      </div>
      {result.status === 'error' ? (
        <div className={styles.error} role="alert">
          <p>기기 정보를 받지 못했어요. 잠시 후 다시 확인해 주세요.</p>
          <Button
            onClick={() => {
              setResult({ status: 'loading', insoles: [] });
              setRetry((value) => value + 1);
            }}
          >
            다시 시도
          </Button>
          <Button
            variant="ghost"
            onClick={() => navigate(ROUTES.DEVICE, { replace: true })}
          >
            기기로 돌아가기
          </Button>
        </div>
      ) : phase === 'intro' ? (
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
              {result.insoles.map((insole, index) => (
                <li
                  key={insole.side}
                  className={styles.row}
                  data-shown={done || index < shownRows}
                  aria-hidden={!done && index >= shownRows}
                >
                  <img
                    src={
                      insole.status === 'connected'
                        ? connectedIcon
                        : searchingIcon
                    }
                    alt=""
                    width="40"
                    height="40"
                  />
                  <div className={styles.name}>
                    <strong>
                      {insole.side === 'left' ? '왼발 인솔' : '오른발 인솔'}
                    </strong>
                    <span>{insole.deviceName}</span>
                  </div>
                  {insole.status === 'connected' ? (
                    <span className={styles.tag}>연결됨</span>
                  ) : (
                    <span className={`${styles.tag} ${styles.searchingTag}`}>
                      찾는 중
                      {index < shownRows && (
                        <SearchingDots
                          side={insole.side}
                          onDone={markConnected}
                        />
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          <BottomActions>
            <Button
              disabled={!done || result.status !== 'ready' || leaving}
              onClick={() => setLeaving(true)}
            >
              기기로 돌아가기
            </Button>
          </BottomActions>
        </>
      )}
    </main>
  );
}
