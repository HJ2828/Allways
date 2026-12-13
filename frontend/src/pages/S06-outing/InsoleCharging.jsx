import { useEffect, useRef, useState } from 'react';
import { Art, PageTitle } from './OutingControls.jsx';
import Card from '../../components/Card.jsx';
import Toggle from '../../components/Toggle.jsx';
import view from './OutingViews.module.css';
import styles from './InsoleCharging.module.css';

const preferenceKey = 'allways.outing.charging-alert-enabled';

export default function InsoleCharging({ charging, onBack }) {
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
      <div className={styles.hero}>
        <Art file="insole-charger-red.png" width={1671} height={941} />
      </div>
      <section className={styles.summary} aria-label="충전 상태 요약">
        <h2>충전 중</h2>
        <p>양쪽 인솔을 충전하고 있어요.</p>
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
          <h2>충전 상태</h2>
          <span>양쪽 감지됨</span>
        </header>
        {charging.feet.map((foot) => (
          <div className={styles.battery} key={foot.side} data-side={foot.side}>
            <div className={styles.label}>
              <b>{foot.label}</b>
              <strong>{foot.batteryPercent}%</strong>
            </div>
            <div
              className={styles.track}
              role="progressbar"
              aria-label={foot.label + ' 배터리'}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={foot.batteryPercent}
            >
              <span style={{ width: `${foot.batteryPercent}%` }} />
            </div>
            <p>충전 중</p>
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
      <p className={styles.hint}>인솔을 빼지 않고 신발째 올려주세요.</p>
    </main>
  );
}
