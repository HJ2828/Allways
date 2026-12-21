import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getDrumGame, getDrumSongs, saveDrumResult } from '../../api/drum.js';
import { ROUTES } from '../../app/routes.js';
import BottomSheet from '../../components/BottomSheet.jsx';
import Button from '../../components/Button.jsx';
import styles from './Drum.module.css';
import {
  clearGameResumePath,
  setGameResumePath,
} from '../../hooks/gameResume.js';
import DrumSongs from './DrumSongs.jsx';
import DrumPlay, { DrumCountdown } from './DrumPlay.jsx';
import DrumResult from './DrumResult.jsx';
import { createRun, stopRun } from './drumRun.js';
import { loadDrumRun, saveDrumRun } from './drumProgress.js';
import { useDrumRun } from './useDrumRun.js';

export default function DrumPage() {
  const [game, setGame] = useState(null);
  useEffect(() => {
    let active = true;
    getDrumGame().then((data) => {
      if (active) setGame(data);
    });
    return () => {
      active = false;
    };
  }, []);
  return game ? <DrumSession game={game} /> : null;
}

function initialRun(game, params) {
  const state = params.get('state');
  const song =
    game.songs.find((item) => item.id === params.get('song') && !item.locked) ??
    game.songs[0];
  if (!state || state === 'default') {
    const saved = loadDrumRun(game);
    return game.songs.some((item) => item.id === saved?.songId && !item.locked)
      ? saved
      : null;
  }
  if (state === 'song-select') return null;
  const run = createRun(game, song);
  if (state === 'countdown') return run;
  if (state === 'result')
    return { ...run, phase: 'result', hits: 21, bestCombo: 12, fastestBpm: 75 };
  if (
    [
      'playing',
      'upcoming',
      'hihat-success',
      'kick-combo',
      'miss',
      'tempo-up',
    ].includes(state)
  ) {
    const elapsedMs = state === 'tempo-up' ? 21000 : 14000;
    return {
      ...run,
      phase: 'playing',
      elapsedMs,
      hits: state === 'hihat-success' ? 10 : state === 'kick-combo' ? 14 : 9,
      combo: state === 'miss' ? 0 : state === 'kick-combo' ? 10 : 5,
      bestCombo: 10,
      tempoLevel: 1,
      notes: [
        { id: 0, atMs: elapsedMs + 400, side: 'left', result: null },
        { id: 1, atMs: elapsedMs + 1200, side: 'right', result: null },
        ...run.notes
          .filter((note) => note.atMs > elapsedMs + 2000)
          .map((note, id) => ({ ...note, id: id + 2 })),
      ],
      feedback: ['hihat-success', 'kick-combo', 'miss'].includes(state)
        ? { type: state, side: state === 'kick-combo' ? 'right' : 'left' }
        : null,
      feedbackUntilMs: elapsedMs + 1500,
      bannerUntilMs: state === 'tempo-up' ? elapsedMs + 1600 : 0,
    };
  }
  return null;
}

function DrumSession({ game }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [songs, setSongs] = useState(game.songs);
  const [entry] = useState(() => {
    const candidate = params.has('state') ? null : loadDrumRun(game);
    const offer = game.songs.some(
      (item) => item.id === candidate?.songId && !item.locked,
    )
      ? candidate
      : null;
    return { offer, initial: offer ? null : initialRun(game, params) };
  });
  const [resumeOffer, setResumeOffer] = useState(entry.offer);
  const [resumeSheetDismissed, setResumeSheetDismissed] = useState(false);
  const initial = entry.initial;
  const song =
    game.songs.find(
      (item) =>
        item.id ===
          (resumeOffer?.songId ?? initial?.songId ?? params.get('song')) &&
        !item.locked,
    ) ?? game.songs[0];
  // 실행 중인 곡을 별도 상태로 유지하여 한 번 더/곡 변경에도 판정 BPM이 정확하게 바뀝니다.
  const [activeSong, setActiveSong] = useState(song);
  const [loading, setLoading] = useState(false);
  const [run, setRun, press, prepareTrack] = useDrumRun(
    game,
    activeSong,
    initial,
    Boolean(resumeOffer) || loading,
  );
  const [audioError, setAudioError] = useState('');
  const phase = run?.phase ?? 'song-select';
  const songId = run?.songId;
  const nextSong =
    songs[songs.findIndex((item) => item.id === run?.songId) + 1];
  const newlyUnlocked = Boolean(
    nextSong?.locked && run?.completed && run.hits > 0,
  );
  useEffect(() => {
    if (resumeOffer) return;
    if (['countdown', 'playing'].includes(phase)) {
      setGameResumePath(ROUTES.GAME_DRUM);
    } else clearGameResumePath();
    setParams(
      { state: phase, ...(songId ? { song: songId } : {}) },
      { replace: true },
    );
  }, [phase, songId, setParams, resumeOffer]);
  useEffect(() => {
    if (run?.phase === 'result' && run.completed) saveDrumResult(run);
  }, [run]);
  const start = async (chosen) => {
    if (loading) return;
    const currentSongs = getDrumSongs();
    const available = currentSongs.find((item) => item.id === chosen.id);
    if (!available || available.locked) return;
    setLoading(true);
    setAudioError('');
    const next = createRun(game, available);
    setSongs(currentSongs);
    setActiveSong(available);
    setRun(next);
    try {
      const prepared = await prepareTrack(available);
      setActiveSong(prepared);
      setResumeOffer(null);
      saveDrumRun(next);
      setGameResumePath(ROUTES.GAME_DRUM);
    } catch (error) {
      setRun(null);
      if (!resumeOffer) {
        saveDrumRun(null);
        clearGameResumePath();
      }
      setAudioError(error.message);
    } finally {
      setLoading(false);
    }
  };
  const exit = () => {
    saveDrumRun(null);
    clearGameResumePath();
    setRun(null);
    navigate(ROUTES.GAME);
  };
  const content = !run ? (
    <>
      <DrumSongs
        songs={songs}
        loading={loading}
        onChoose={start}
        onExit={exit}
      />
      <BottomSheet
        open={Boolean(resumeOffer) && !resumeSheetDismissed}
        onDragClose={loading ? null : () => setResumeSheetDismissed(true)}
        title="다시 할까요?"
      >
        <div className={styles.resumeActions}>
          <Button
            variant="secondary"
            onClick={() => {
              saveDrumRun(null);
              clearGameResumePath();
              setResumeOffer(null);
              setRun(null);
              setParams({ state: 'song-select' }, { replace: true });
            }}
          >
            그만하기
          </Button>
          <Button
            disabled={loading}
            onClick={async () => {
              setLoading(true);
              try {
                const prepared = await prepareTrack(activeSong);
                setActiveSong(prepared);
                setRun(resumeOffer);
                setResumeOffer(null);
                setGameResumePath(ROUTES.GAME_DRUM);
              } catch (error) {
                setAudioError(error.message);
              } finally {
                setLoading(false);
              }
            }}
          >
            확인
          </Button>
        </div>
      </BottomSheet>
    </>
  ) : null;
  const stop = () => {
    if (run?.phase === 'playing') saveDrumResult(stopRun(run));
    saveDrumRun(null);
    setRun((current) => stopRun(current));
  };
  const screen =
    content ??
    (phase === 'countdown' ? (
      <DrumCountdown run={run} game={game} onStop={stop} />
    ) : phase === 'playing' ? (
      <DrumPlay
        run={run}
        game={game}
        song={activeSong}
        onStop={stop}
        onPress={press}
      />
    ) : (
      <DrumResult
        run={run}
        song={activeSong}
        newlyUnlocked={newlyUnlocked}
        unlockedTitle={nextSong?.title}
        onAgain={() => start(activeSong)}
        onExit={exit}
      />
    ));
  return (
    <>
      {screen}
      <BottomSheet
        open={Boolean(audioError)}
        title={audioError}
        onClose={() => setAudioError('')}
      >
        <Button onClick={() => setAudioError('')}>확인</Button>
      </BottomSheet>
    </>
  );
}
