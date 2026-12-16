import { useEffect, useState } from 'react';
import loadingPoster from '../assets/character/poster/08-loading.png';
import Ieumi from './Ieumi.jsx';
import styles from './ScreenLoading.module.css';

const INDICATOR_DELAY_MS = 300;
const MOTION_DELAY_MS = 1200;
const CHARACTER_SIZE = 140;

export default function ScreenLoading({ children = '불러오는 중이에요.' }) {
  const [visible, setVisible] = useState(false);
  const [animated, setAnimated] = useState(false);

  useEffect(() => {
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const indicator = window.setTimeout(() => setVisible(true), INDICATOR_DELAY_MS);
    const motion = window.setTimeout(() => {
      if (!motionPreference.matches) setAnimated(true);
    }, MOTION_DELAY_MS);
    const stopMotion = (event) => {
      if (event.matches) setAnimated(false);
    };
    motionPreference.addEventListener('change', stopMotion);

    return () => {
      window.clearTimeout(indicator);
      window.clearTimeout(motion);
      motionPreference.removeEventListener('change', stopMotion);
    };
  }, []);

  return (
    <main className={styles.screen}>
      <div className={styles.status} role="status">
        {visible && (
          <>
            {animated ? (
              <Ieumi motion="loading" size={CHARACTER_SIZE} />
            ) : (
              <img
                src={loadingPoster}
                width={CHARACTER_SIZE}
                height={CHARACTER_SIZE}
                alt=""
              />
            )}
            <span className={styles.spinner} aria-hidden="true" />
            <p>{children}</p>
          </>
        )}
      </div>
    </main>
  );
}
