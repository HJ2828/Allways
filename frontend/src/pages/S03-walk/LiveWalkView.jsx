import { useEffect, useState } from 'react';
import Card from '../../components/Card.jsx';
import FootContactCard from './FootContactCard.jsx';
import PressurePlayback from './PressurePlayback.jsx';
import styles from './LiveWalkView.module.css';
import { useLivePressure } from './useLivePressure.js';

export default function LiveWalkView() {
  const [paused, setPaused] = useState(false);
  const feet = useLivePressure(paused);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  return (
    <main className={styles.content}>
      <section aria-labelledby="live-contact-title">
        <h2 id="live-contact-title">지금 발이 닿는 모습</h2>
        <FootContactCard
          footContact={{ left: feet.left.contact, right: feet.right.contact }}
          pressure={{ left: feet.left.levels, right: feet.right.levels }}
          sensorValues={{ left: feet.left.pressure, right: feet.right.pressure }}
          imuOnly={feet.isLight}
          live
        />
      </section>
      {!feet.isLight && (
        <>
          <hr className={styles.divider} />
          <section aria-labelledby="live-pressure-title">
            <h2 id="live-pressure-title">발에 실린 힘의 이동</h2>
            <Card className={styles.pressure}>
              <p>발을 디딜 때 힘이 이동하는 경로예요.</p>
              <PressurePlayback liveFeet={feet} paused={paused} onTogglePause={() => setPaused((value) => !value)} />
              <p>센서 3점 기반 근사값</p>
            </Card>
          </section>
        </>
      )}
    </main>
  );
}
