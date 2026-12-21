import { useEffect, useRef, useState } from 'react';
import { Art, PageTitle } from './OutingControls.jsx';
import Card from '../../components/Card.jsx';
import Toggle from '../../components/Toggle.jsx';
import { useBleDevice } from '../../hooks/useBleDevice.js';
import view from './OutingViews.module.css';
import styles from './InsoleCharging.module.css';

const preferenceKey = 'allways.outing.charging-alert-enabled';

const batteryLabels = {
  charging: '충전 중',
  complete: '충전 완료',
  unavailable: '상태 확인 불가',
};

function getLiveBattery(device, previousStatus) {
  const connected = device.status === 'connected';
  const batteryPercent = connected ? device.batteryPercent : null;
  let status = 'unavailable';
  if (connected && device.charging === true) status = 'charging';
  if (connected && device.charging === false && batteryPercent != null) {
    const wasCharging = previousStatus === 'charging' || previousStatus === 'complete';
    status = wasCharging && batteryPercent === 100 ? 'complete' : 'idle';
  }
  return { batteryPercent, connected, status };
}

export default function InsoleCharging({ charging, live, onBack }) {
  const ble = useBleDevice();
  const [previousStatus, setPreviousStatus] = useState({});
  const liveFeet = {
    left: getLiveBattery(ble.left, previousStatus.left),
    right: getLiveBattery(ble.right, previousStatus.right),
  };
  const leftStatus = liveFeet.left.status;
  const rightStatus = liveFeet.right.status;
  // Preserve an observed charging transition, and forget it when the connection is lost.
  if (live && (leftStatus !== previousStatus.left || rightStatus !== previousStatus.right)) {
    setPreviousStatus({ left: leftStatus, right: rightStatus });
  }

  const feet = charging.feet.map(foot => ({
    ...foot,
    ...(live ? liveFeet[foot.side] : { connected: true, status: 'charging' }),
  }));
  const connectedCount = feet.filter(foot => foot.connected).length;
  const chargingCount = feet.filter(foot => foot.status === 'charging').length;
  const complete = feet.every(foot => foot.status === 'complete');
  const status = complete ? 'complete' : chargingCount ? 'charging' : 'battery';
  const connectionSummary = [
    '인솔의 연결 상태를 확인해 주세요.',
    '한쪽 인솔만 연결되어 있어요.',
    '양쪽 인솔이 연결되어 있어요.',
  ][connectedCount];
  const summary = {
    charging: chargingCount === 2 ? '양쪽 인솔을 충전하고 있어요.' : '한쪽 인솔을 충전하고 있어요.',
    complete: '양쪽 인솔의 충전이 끝났어요.',
    battery: connectionSummary,
  }[status];
  const connection = live ? ['연결 안됨', '한쪽 연결됨', '양쪽 연결됨'][connectedCount] : '양쪽 감지됨';
  const batteriesRef = useRef(null);
  const [barsVisible, setBarsVisible] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  useEffect(() => {
    if (!batteriesRef.current || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setBarsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(batteriesRef.current);
    return () => observer.disconnect();
  }, []);
  const [enabled, setEnabled] = useState(() => {
    const saved = localStorage.getItem(preferenceKey);
    return saved === null ? charging.notificationEnabled : saved === 'true';
  });
  function changeNotification(next) {
    localStorage.setItem(preferenceKey, String(next));
    setEnabled(next);
  }
  return (
    <main className={`${view.page} ${styles.screen}`}>
      <PageTitle back={onBack}>스마트 인솔</PageTitle>
      <div className={styles.hero} data-charge-status={status}>
        <Art file={complete ? 'insole-charger.png' : 'insole-charger-red.png'} width={1671} height={941} />
      </div>
      <section className={styles.summary} aria-label={status === 'battery' ? '배터리 상태 요약' : '충전 상태 요약'}>
        <div aria-live="polite">
          <h2>{status === 'battery' ? '배터리 잔량' : batteryLabels[status]}</h2>
          <p>{summary}</p>
        </div>
        <div className={styles.badge}>
          <Art file="charging-badge-bg.svg" width={52} />
          <Art file="charging-battery.svg" width={29} />
        </div>
      </section>
      <Card
        ref={batteriesRef}
        className={`${styles.batteries} ${barsVisible ? styles.barsVisible : ''}`}
      >
        <header>
          <h2>{status === 'battery' ? '배터리 상태' : '충전 상태'}</h2>
          <span>{connection}</span>
        </header>
        {feet.map((foot) => (
          <div className={styles.battery} key={foot.side} data-side={foot.side}>
            <div className={styles.label}>
              <b>{foot.label}</b>
              <strong>{foot.batteryPercent == null ? '—' : `${foot.batteryPercent}%`}</strong>
            </div>
            {foot.batteryPercent == null ? <div className={styles.track} aria-hidden="true" /> : <div
              className={styles.track}
              role="progressbar"
              aria-label={foot.label + ' 배터리'}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={foot.batteryPercent}
            >
              <span style={{ width: `${foot.batteryPercent}%` }} />
            </div>}
            {batteryLabels[foot.status] && <p>{batteryLabels[foot.status]}</p>}
          </div>
        ))}
      </Card>
      <Card className={styles.notification}>
        <Art file="charging-bell.svg" width={24} />
        <div>
          <b id="charging-alert-title">충전 완료 알림</b>
          <p id="charging-alert-description">충전이 끝나면 알려드려요.</p>
        </div>
        <Toggle
          checked={enabled}
          onChange={changeNotification}
          aria-labelledby="charging-alert-title"
          aria-describedby="charging-alert-description"
        />
      </Card>
      {status === 'charging' && <p className={styles.hint}>인솔을 빼지 않고 신발째 올려주세요.</p>}
    </main>
  );
}
