import wall from '../../assets/drum/stage-wall.svg';
import lights from '../../assets/drum/spotlights.svg';
import brightLights from '../../assets/drum/spotlights-bright.svg';
import curtain from '../../assets/drum/curtain.svg';
import floor from '../../assets/drum/floor.svg';
import floorEdge from '../../assets/drum/floor-edge.svg';
import hihat from '../../assets/drum/hihat.svg';
import hihatHit from '../../assets/drum/hihat-hit.svg';
import kick from '../../assets/drum/kick.svg';
import kickHit from '../../assets/drum/kick-hit.svg';
import styles from './Drum.module.css';

export default function DrumStage({ children, bright = false }) {
  return (
    <main className={styles.stage}>
      <div className={styles.scenery} aria-hidden="true">
        <img className={styles.wall} src={wall} alt="" />
        <img
          className={styles.lights}
          src={bright ? brightLights : lights}
          alt=""
        />
        <img className={styles.curtain} src={curtain} alt="" />
        <img className={styles.floor} src={floor} alt="" />
        <img className={styles.floorEdge} src={floorEdge} alt="" />
      </div>
      <div className={styles.scene}>{children}</div>
    </main>
  );
}

export function DrumKit({
  countdown = false,
  feedback,
  feedbacks = feedback ? [feedback] : [],
}) {
  const hihatSuccess = feedbacks.some(
    (item) => item.side === 'left' && item.type !== 'miss',
  );
  const kickSuccess = feedbacks.some(
    (item) => item.side === 'right' && item.type !== 'miss',
  );
  return (
    <div
      className={`${styles.kit} ${countdown ? styles.countdownKit : ''}`}
      aria-hidden="true"
    >
      <div className={styles.hihat}>
        <img src={hihatSuccess ? hihatHit : hihat} alt="" />
      </div>
      <div className={styles.kick} data-hit={kickSuccess}>
        <img src={kickSuccess ? kickHit : kick} alt="" />
      </div>
      {countdown && (
        <>
          <p className={styles.leftLabel}>왼발 · 하이햇</p>
          <p className={styles.rightLabel}>오른발 · 킥</p>
        </>
      )}
    </div>
  );
}
