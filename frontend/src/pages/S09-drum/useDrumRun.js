import { useCallback, useEffect, useRef, useState } from 'react';
import { useFootInput } from '../../hooks/useFootInput.js';
import { advance, hit } from './drumRun.js';
import { saveDrumRun } from './drumProgress.js';
import { playDrumSound } from './drumAudio.js';
import { prepareDrumTrack } from './drumTrack.js';

export function useDrumRun(game, song, initial, suspended = false) {
  const [run, renderRun] = useState(initial);
  const latest = useRef(run);
  const track = useRef(null);
  const prepareTrack = async (chosen) => {
    const player = await prepareDrumTrack(chosen.audioUrl);
    track.current?.pause();
    track.current = player;
    return { ...chosen, durationMs: player.durationMs };
  };
  // 이동 직전에도 최신 판을 저장합니다. 종료한 판이 이전 값으로 복원되지 않게 합니다.
  const setRun = useCallback((value) => {
    const next = typeof value === 'function' ? value(latest.current) : value;
    latest.current = next;
    renderRun(next);
  }, []);
  const clock = useRef(0);
  const press = (side) => {
    if (suspended || document.hidden || !document.hasFocus()) return;
    const now = performance.now();
    const extra =
      document.hidden || !document.hasFocus() ? 0 : now - clock.current;
    clock.current = now;
    setRun((previous) =>
      previous?.phase === 'playing'
        ? hit(
            game,
            song,
            previous,
            side,
            track.current
              ? track.current.currentMs()
              : previous.elapsedMs + extra,
          )
        : previous,
    );
    playDrumSound(side);
  };
  useFootInput({
    enabled: !suspended && run?.phase === 'playing',
    onPress: press,
  });
  useEffect(() => {
    clock.current = performance.now();
    if (suspended || !['countdown', 'playing'].includes(run?.phase))
      return undefined;
    const pause = () => {
      track.current?.pause();
      clock.current = performance.now();
    };
    const resume = () => {
      clock.current = performance.now();
      if (
        !document.hidden &&
        document.hasFocus() &&
        latest.current?.phase === 'playing'
      ) {
        track.current?.play(latest.current.elapsedMs);
      }
    };
    const visibility = () => (document.hidden ? pause() : resume());
    window.addEventListener('blur', pause);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', visibility);
    resume();
    const timer = setInterval(() => {
      const now = performance.now();
      const delta = now - clock.current;
      clock.current = now;
      if (document.hidden || !document.hasFocus()) return;
      setRun((previous) => {
        if (previous.phase === 'countdown') {
          const elapsed = Math.min(
            game.countdownMs,
            previous.countdownElapsedMs + delta,
          );
          return {
            ...previous,
            countdownElapsedMs: elapsed,
            phase: elapsed >= game.countdownMs ? 'playing' : 'countdown',
          };
        }
        return advance(
          game,
          song,
          previous,
          track.current
            ? track.current.currentMs()
            : previous.elapsedMs + delta,
        );
      });
    }, 25);
    return () => {
      clearInterval(timer);
      pause();
      window.removeEventListener('blur', pause);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [run?.phase, game, song, setRun, suspended]);
  useEffect(() => {
    if (suspended) return undefined;
    const save = () => saveDrumRun(latest.current);
    const timer = setInterval(save, 500);
    window.addEventListener('pagehide', save);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [suspended]);
  return [run, setRun, press, prepareTrack];
}
