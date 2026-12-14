import Button from '../../components/Button.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import DrumStage from './DrumStage.jsx';
import { StopButton } from './DrumPlay.jsx';
import styles from './Drum.module.css';

export default function DrumSongs({
  songs,
  onChoose,
  onExit,
  loading = false,
}) {
  return (
    <DrumStage>
      <StopButton onStop={onExit} />
      <header className={styles.songHeading}>
        <h1>드럼 합주</h1>
        <p>곡을 골라 주세요</p>
      </header>
      <div className={styles.songMascot}>
        <Ieumi motion="wink" size={294} />
      </div>
      <div
        className={styles.songs}
        role="group"
        aria-label="곡 선택"
        aria-busy={loading}
      >
        {songs.map((song) => {
          const locked = song.locked;
          return (
            <Button
              key={song.id}
              variant="ghost"
              className={styles.song}
              data-unlocked={!locked}
              disabled={locked || loading}
              onClick={() => onChoose(song)}
            >
              <span>
                <strong>{song.title}</strong>
                {song.description && <small>{song.description}</small>}
              </span>
              <b>{song.difficulty}</b>
            </Button>
          );
        })}
      </div>
    </DrumStage>
  );
}
