import { useEffect, useRef } from 'react';
import { createWholeFootLiftDetector, createStepDetector } from '../ble/gameInput.js';
import { createImuMotionDetector } from '../ble/imu.js';
import { getImuMotionConfig } from '../ble/imuCalibration.js';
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
    const imuDetector = (side) => createImuMotionDetector({
      ...getImuMotionConfig(side),
      // 게임 측정 1단계는 걷기보다 작은 동작인 '발 들고 유지'를 잡아야 한다.
      // pitch만 낮추고 roll-only 회전은 기존 판정에서 계속 제외한다.
      ...(bleGesture === 'whole-foot-lift'
        ? { liftStartDeg: 5, liftReleaseDeg: 2.5, confirmMs: 60 }
        : {}),
    });
    const detectors = {
      left: { pressure: makeDetector(), imu: imuDetector('left') },
      right: { pressure: makeDetector(), imu: imuDetector('right') },
    };
    return subscribeFootSamples(
      (side, sample, atMs) => {
        const isLight = sample.pressure == null;
        const event = isLight
          ? detectors[side].imu.push(sample, atMs)
          : detectors[side].pressure.push(sample.pressure, atMs);
        const normalizedEvent = isLight && bleGesture === 'whole-foot-lift'
          ? event === 'press' ? 'release' : event === 'release' ? 'press' : event
          : event;
        if (normalizedEvent === 'press') callbacks.current.onPress?.(side, { source: 'ble' });
        if (normalizedEvent === 'release') callbacks.current.onRelease?.(side, { source: 'ble' });
      },
      (side) => {
        if (detectors[side].pressure.active || detectors[side].imu.active)
          callbacks.current.onRelease?.(side, { source: 'ble' });
        detectors[side] = {
          pressure: makeDetector(),
          imu: imuDetector(side),
        };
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
