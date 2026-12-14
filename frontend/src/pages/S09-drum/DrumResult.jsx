import Card from '../../components/Card.jsx';
import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import confetti from '../../assets/drum/confetti.svg';
import DrumStage from './DrumStage.jsx';
import styles from './Drum.module.css';

export default function DrumResult({
  run,
  song,
  newlyUnlocked,
  unlockedTitle,
  onAgain,
  onExit,
}) {
  const difference = run.hits - song.previousHits;
  return (
    <DrumStage bright>
      <img className={styles.confetti} src={confetti} alt="" />
      <div className={styles.resultMascot}>
        <Ieumi motion="greet" size={284} />
      </div>
      <h1 className={styles.encore}>앙코르!</h1>
      <Card className={styles.resultCard}>
        <dl>
          <div>
            <dt>성공</dt>
            <dd>{run.hits}회</dd>
          </div>
          <div>
            <dt>최고 콤보</dt>
            <dd>{run.bestCombo}</dd>
          </div>
          <div>
            <dt>난이도</dt>
            <dd>{song.difficulty}</dd>
          </div>
        </dl>
        {difference > 0 && <p>지난번보다 {difference}회 더 밟았어요</p>}
      </Card>
      {newlyUnlocked && (
        <p className={styles.unlocked}>새 곡 '{unlockedTitle}'가 열렸어요</p>
      )}
      <div className={styles.resultActions}>
        <Button variant="ghost" size="large" onClick={onExit}>
          다른 게임
        </Button>
        <Button size="large" onClick={onAgain}>
          한 번 더
        </Button>
      </div>
    </DrumStage>
  );
}
