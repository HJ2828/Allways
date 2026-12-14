// 노트 생성/판정은 DOM 및 오디오에서 분리합니다. 추후 chart/음원으로 교체 가능합니다.
export function bpmAt(game, song, elapsedMs) {
  return (
    song.bpm +
    Math.min(2, Math.floor(elapsedMs / game.tempoChangeMs)) * game.tempoStep
  );
}

export function createNotes(game, song, random = Math.random) {
  if (song.chart)
    return song.chart.map((note, id) => ({ ...note, id, result: null }));
  const notes = [];
  for (
    let atMs = game.approachMs;
    atMs <= game.durationMs - game.hitWindowMs;
  ) {
    notes.push({
      id: notes.length,
      atMs,
      side: random() < 0.5 ? 'left' : 'right',
      result: null,
    });
    atMs += 60000 / bpmAt(game, song, atMs);
  }
  return notes;
}

export function createRun(game, song, random = Math.random) {
  return {
    songId: song.id,
    phase: 'countdown',
    elapsedMs: 0,
    countdownElapsedMs: 0,
    notes: createNotes(game, song, random),
    hits: 0,
    combo: 0,
    bestCombo: 0,
    fastestBpm: song.bpm,
    feedback: null,
    feedbackBySide: {},
    feedbackUntilMs: 0,
    bannerUntilMs: 0,
    tempoLevel: 0,
    completed: false,
  };
}

export function advance(game, song, previous, elapsedMs) {
  if (previous.phase !== 'playing') return previous;
  const durationMs = song.durationMs ?? game.durationMs;
  const time = Math.min(durationMs, Math.max(previous.elapsedMs, elapsedMs));
  let run = { ...previous, elapsedMs: time };
  const level = Math.min(2, Math.floor(time / game.tempoChangeMs));
  if (!song.chart && level > run.tempoLevel && time < durationMs) {
    run.tempoLevel = level;
    run.bannerUntilMs = time + 1600;
  }
  run.fastestBpm = Math.max(
    run.fastestBpm,
    song.chart ? song.bpm : bpmAt(game, song, time),
  );
  let missed;
  run.notes = run.notes.map((note) => {
    if (!note.result && time > note.atMs + game.hitWindowMs) {
      missed = note;
      run.feedbackBySide = {
        ...run.feedbackBySide,
        [note.side]: { type: 'miss', side: note.side, untilMs: time + 650 },
      };
      return { ...note, result: 'miss' };
    }
    return note;
  });
  if (missed) {
    run.combo = 0;
    run.feedback = { type: 'miss', side: missed.side };
    run.feedbackUntilMs = time + 650;
  }
  if (time >= durationMs) run = { ...run, phase: 'result', completed: true };
  return run;
}

export function hit(game, song, previous, side, elapsedMs) {
  if (previous.phase !== 'playing' || !['left', 'right'].includes(side))
    return previous;
  const run = advance(game, song, previous, elapsedMs);
  if (run.phase !== 'playing') return run;
  const target = run.notes
    .filter(
      (note) =>
        !note.result &&
        note.side === side &&
        Math.abs(note.atMs - run.elapsedMs) <= game.hitWindowMs,
    )
    .sort(
      (a, b) =>
        Math.abs(a.atMs - run.elapsedMs) - Math.abs(b.atMs - run.elapsedMs),
    )[0];
  if (!target) return run; // 빈 입력에는 감점하지 않습니다. 노트를 놓쳤을 때만 콤보를 초기화합니다.
  const combo = run.combo + 1;
  const feedback = {
    type:
      side === 'right' && combo >= 10
        ? 'kick-combo'
        : side === 'left'
          ? 'hihat-success'
          : 'kick-success',
    side,
  };
  return {
    ...run,
    notes: run.notes.map((note) =>
      note.id === target.id ? { ...note, result: 'hit' } : note,
    ),
    hits: run.hits + 1,
    combo,
    bestCombo: Math.max(run.bestCombo, combo),
    feedback,
    feedbackBySide: {
      ...run.feedbackBySide,
      [side]: { ...feedback, untilMs: run.elapsedMs + 650 },
    },
    feedbackUntilMs: run.elapsedMs + 650,
  };
}

export function activeFeedbacks(run) {
  const feedbacks = Object.values(run.feedbackBySide ?? {}).filter(
    (item) => item.untilMs > run.elapsedMs,
  );
  // 디자인 미리보기와 기존 저장 데이터도 지원합니다.
  if (!feedbacks.length && run.feedback && run.feedbackUntilMs > run.elapsedMs)
    return [run.feedback];
  return feedbacks;
}

export function stopRun(run) {
  return { ...run, phase: 'result', completed: false };
}

export function canUnlockDisco(run) {
  return run.songId === 'jangdan' && run.completed && run.hits > 0;
}

export function viewState(run) {
  if (run.phase !== 'playing') return run.phase;
  if (run.bannerUntilMs > run.elapsedMs) return 'tempo-up';
  if (run.feedback && run.feedbackUntilMs > run.elapsedMs)
    return run.feedback.type === 'kick-success'
      ? 'kick-combo'
      : run.feedback.type;
  return 'upcoming';
}
