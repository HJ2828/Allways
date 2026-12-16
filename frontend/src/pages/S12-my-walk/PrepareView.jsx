import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { getMyWalkPrepareChecks } from '../../api/index.js';
import { ROUTES } from '../../app/routes.js';
import { ble, sensorHealth } from '../../ble/index.js';
import {
  clearMyWalkBaseline, createStandingCapture, isFreshFoot, saveMyWalkBaseline,
} from '../../ble/myWalkMeasurement.js';
import { clearImuCalibration, saveImuNeutral } from '../../ble/imuCalibration.js';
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
// 연결과 센서 수신이 확인되면, 양발로 가만히 서 있는 값의 중앙값을 측정합니다.

const TITLE_MS = 300;
const PHOTO_MS = 900;
const CARD_MS = 1500;
function PrepareView() {
  const navigate = useNavigate();
  const [checks, setChecks] = useState([]);
  const [ready, setReady] = useState({ left: false, right: false, sensor: false });
  const [isLight, setIsLight] = useState(false);
  const [baseline, setBaseline] = useState(null);
  const imuSamples = useRef({ left: [], right: [] });
  const lightSeen = useRef({ left: false, right: false });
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

  useEffect(() => {
    clearMyWalkBaseline();
    clearImuCalibration();
    const capture = createStandingCapture();
    const unsubscribe = ble.onSamples((side, samples) => {
      capture.push(side, samples);
      for (const sample of samples) {
        if (!sample.p) imuSamples.current[side].push(sample);
        if (!sample.p) lightSeen.current[side] = true;
      }
      imuSamples.current[side] = imuSamples.current[side].slice(-120);
    });
    const check = () => {
      const snapshot = ble.getSnapshot();
      const now = Date.now();
      const left = isFreshFoot(snapshot.left, now);
      const right = isFreshFoot(snapshot.right, now);
      const light = ['left', 'right'].every((side) =>
        lightSeen.current[side] || (snapshot[side].info?.packetFmt ?? 0) >= 0x10,
      );
      setIsLight(light);
      if (!left) capture.reset('left');
      if (!right) capture.reset('right');
      const good = left && right &&
        !sensorHealth.left.broken().some(Boolean) &&
        !sensorHealth.right.broken().some(Boolean);
      const nextBaseline = good ? capture.baseline(now) : null;
      const imuReady = light && left && right &&
        imuSamples.current.left.length >= 12 && imuSamples.current.right.length >= 12;
      setReady({ left, right, sensor: light ? imuReady : Boolean(nextBaseline) });
      setBaseline(light ? null : nextBaseline);
    };
    check();
    const timer = setInterval(check, 200);
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, []);

  const allChecked = checks.length > 0 && ready.left && ready.right && ready.sensor;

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
          {checks.map(({ id, label, resultText }) => {
            const done = ready[id];
            const displayedResult = isLight && id === 'sensor' ? '측정하지 않음' : resultText;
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
                  {done ? displayedResult : ''}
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
          onClick={() => {
            const snapshot = ble.getSnapshot();
            const light = ['left', 'right'].every((side) =>
              lightSeen.current[side] || (snapshot[side].info?.packetFmt ?? 0) >= 0x10,
            );
            if (light ? saveImuNeutral(imuSamples.current) : saveMyWalkBaseline(baseline))
              navigate(`${ROUTES.MY_WALK}?state=lift`);
          }}
        >
          다음
        </Button>
      </BottomActions>
    </main>
  );
}

export default PrepareView;
