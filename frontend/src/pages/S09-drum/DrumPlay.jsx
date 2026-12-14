import Button from '../../components/Button.jsx';
import Card from '../../components/Card.jsx';
import Ieumi from '../../components/Ieumi.jsx';
import lane from '../../assets/drum/lane.svg';
import laneLine from '../../assets/drum/lane-line.svg';
import hitZone from '../../assets/drum/hit-zone.svg';
import noteHihat from '../../assets/drum/note-hihat.svg';
import noteKick from '../../assets/drum/note-kick.svg';
import hitGlow from '../../assets/drum/hit-glow.svg';
import missGlow from '../../assets/drum/miss-glow.svg';
import feetLeft from '../../assets/drum/feet-left.svg';
import feetRight from '../../assets/drum/feet-right.svg';
import DrumStage, { DrumKit } from './DrumStage.jsx';
import { activeFeedbacks, viewState } from './drumRun.js';
import styles from './Drum.module.css';

export function DrumCountdown({ run, game, onStop }) {
  const count = Math.max(
    1,
    Math.ceil((game.countdownMs - run.countdownElapsedMs) / 1000),
  );
  return (
    <DrumStage bright>
      <StopButton onStop={onStop} />
      <div className={styles.countdownMascot}>
        <Ieumi motion="dance-rhythm" size={284} />
      </div>
      <div className={styles.countdown} role="timer" aria-live="polite">
        {count}
      </div>
      <p className={styles.countdownHint}>박자를 같이 세어 볼까요?</p>
      <DrumKit countdown />
    </DrumStage>
  );
}

export function StopButton({ onStop }) {
  return (
    <div className={styles.stop}>
      <Button variant="neutral" size="medium" onClick={onStop}>
        그만하기
      </Button>
    </div>
  );
}

export default function DrumPlay({ run, game, song, onStop, onPress }) {
  const durationMs = song.durationMs ?? game.durationMs;
  const state = viewState(run);
  const feedback = run.feedbackUntilMs > run.elapsedMs ? run.feedback : null;
  const feedbacks = activeFeedbacks(run);
  const next = run.notes.find(
    (note) => !note.result && note.atMs >= run.elapsedMs - game.hitWindowMs,
  );
  const side = feedback?.side ?? next?.side ?? 'left';
  const success = feedback && feedback.type !== 'miss';
  const title =
    feedback?.type === 'miss'
      ? '괜찮아요'
      : feedback?.type === 'kick-combo'
        ? `콤보 ${run.combo}!`
        : success
          ? '좋아요!'
          : next?.side === 'right'
            ? '오른발 준비'
            : '왼발 준비';
  const description =
    feedback?.type === 'miss'
      ? '다음 박자에 맞춰 봐요'
      : feedback?.type === 'kick-combo'
        ? '리듬을 잘 타고 있어요'
        : success
          ? `다음은 ${next?.side === 'right' ? '오른발 · 킥' : '왼발 · 하이햇'}`
          : next?.side === 'right'
            ? '분홍 원이 테두리에 닿으면 쿵'
            : '금색 원이 테두리에 닿으면 쿵';
  const motion =
    state === 'tempo-up'
      ? 'wink'
      : state === 'kick-combo'
        ? 'bounce'
        : 'dance-rhythm';
  return (
    <DrumStage bright={success}>
      <StopButton onStop={onStop} />
      <strong className={styles.hits}>{run.hits}회</strong>
      <div className={styles.hud}>
        <p>드럼 합주 · {song.difficulty}</p>
        <div
          className={styles.timeTrack}
          role="progressbar"
          aria-label="연주 진행"
          aria-valuemin={0}
          aria-valuemax={Math.ceil(durationMs / 1000)}
          aria-valuenow={Math.floor(run.elapsedMs / 1000)}
        >
          <span style={{ width: `${(run.elapsedMs / durationMs) * 100}%` }} />
        </div>
      </div>
      {run.combo > 0 && (
        <strong className={styles.combo}>콤보 {run.combo}</strong>
      )}
      <div className={styles.playMascot}>
        <Ieumi motion={motion} size={170} />
      </div>
      <div className={styles.lanes}>
        <img className={styles.laneLeft} src={lane} alt="" />
        <img className={styles.laneRight} src={lane} alt="" />
        <img className={styles.lineLeft} src={laneLine} alt="" />
        <img className={styles.lineRight} src={laneLine} alt="" />
        <img className={styles.hitZone} src={hitZone} alt="" />
        {run.notes
          .filter(
            (note) =>
              !note.result &&
              note.atMs - run.elapsedMs <= game.approachMs &&
              note.atMs - run.elapsedMs >= -game.hitWindowMs,
          )
          .map((note) => {
            const progress = 1 - (note.atMs - run.elapsedMs) / game.approachMs;
            return (
              <span
                className={styles.note}
                data-side={note.side}
                key={note.id}
                style={{
                  top: `calc(var(--drum-note-start) + var(--drum-note-travel) * ${progress})`,
                }}
              >
                <img
                  src={note.side === 'left' ? noteHihat : noteKick}
                  alt={note.side === 'left' ? '왼발 하이햇' : '오른발 킥'}
                />
              </span>
            );
          })}
        {feedbacks.map((item) => (
          <div key={item.side} className={styles.glow} data-side={item.side}>
            <img src={item.type !== 'miss' ? hitGlow : missGlow} alt="" />
            <strong>{item.type !== 'miss' ? '좋아요!' : '괜찮아요'}</strong>
          </div>
        ))}
      </div>
      <DrumKit feedback={feedback} feedbacks={feedbacks} />
      <div className={styles.footTargets}>
        <Button
          variant="ghost"
          aria-label="왼발 하이햇"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            onPress('left');
          }}
          onClick={(event) => {
            if (event.detail === 0) onPress('left');
          }}
        />
        <Button
          variant="ghost"
          aria-label="오른발 킥"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            onPress('right');
          }}
          onClick={(event) => {
            if (event.detail === 0) onPress('right');
          }}
        />
      </div>
      {state === 'tempo-up' ? (
        <div className={styles.tempoBanner} role="status">
          박자가 조금 빨라져요
        </div>
      ) : (
        <Card className={styles.guide}>
          <img src={side === 'left' ? feetLeft : feetRight} alt="" />
          <div role="status">
            <h2 data-success={success}>{title}</h2>
            <p>{description}</p>
          </div>
        </Card>
      )}
    </DrumStage>
  );
}
