import { useEffect, useRef } from 'react';
import { createWholeFootLiftDetector, createStepDetector } from '../ble/gameInput.js';
import { subscribeFootSamples } from '../ble/subscribeFootSamples.js';

// BLE 디딤/발 들기와 키보드 대체 입력을 같은 발 이벤트로 전달합니다.
// auto-repeat, 편집 중 입력, 포커스를 잃은 키의 가짜 release를 제외합니다.
export function useFootInput({
  enabled = true,
  onPress,
  onRelease,
  onReset,
  bleGesture = 'step',
} = {}) {
  const callbacks = useRef({ onPress, onRelease, onReset });
  useEffect(() => {
    callbacks.current = { onPress, onRelease, onReset };
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const makeDetector = bleGesture === 'whole-foot-lift' ? createWholeFootLiftDetector : createStepDetector;
    const detectors = { left: makeDetector(), right: makeDetector() };
    return subscribeFootSamples(
      (side, sample, atMs) => {
        const event = detectors[side].push(sample.pressure, atMs);
        if (event === 'press') callbacks.current.onPress?.(side, { source: 'ble' });
        if (event === 'release') callbacks.current.onRelease?.(side, { source: 'ble' });
      },
      (side) => {
        if (detectors[side].active) callbacks.current.onRelease?.(side, { source: 'ble' });
        detectors[side] = makeDetector();
      },
    );
  }, [enabled, bleGesture]);
  useEffect(() => {
    if (!enabled) return undefined;
    const held = new Set();
    const sideOf = (code) =>
      ({ ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyL: 'right' })[
        code
      ];
    const reset = () => {
      held.clear();
      callbacks.current.onReset?.();
    };
    const down = (event) => {
      const side = sideOf(event.code);
      if (
        !side ||
        event.target?.closest?.(
          'input, textarea, select, [contenteditable="true"]',
        ) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey
      )
        return;
      event.preventDefault();
      if (event.repeat || held.has(event.code)) return;
      const alreadyDown = [...held].some((code) => sideOf(code) === side);
      held.add(event.code);
      if (!alreadyDown) callbacks.current.onPress?.(side, { source: 'keyboard' });
    };
    const up = (event) => {
      const side = sideOf(event.code);
      if (!side || !held.delete(event.code)) return;
      event.preventDefault();
      if (![...held].some((code) => sideOf(code) === side))
        callbacks.current.onRelease?.(side, { source: 'keyboard' });
    };
    const visibility = () => {
      if (document.hidden) reset();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [enabled]);
}
