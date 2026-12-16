import { useEffect, useRef, useState } from 'react';
import { useFootInput } from '../../hooks/useFootInput.js';
import { createMeasurement, measure, getBeat, measurementInputType } from './preparationMachine.js';
import { playBeatCue } from './beatCue.js';

export function usePreparation(step, onSuccess) {
  const [measurement, setMeasurement] = useState(() =>
    createMeasurement(step, performance.now()),
  );
  const latest = useRef(onSuccess);
  const cueCycle = useRef(-1);
  useEffect(() => {
    latest.current = onSuccess;
  });
  useEffect(() => {
    if (
      step === 3 &&
      ['active', 'success'].includes(measurement.status) &&
      getBeat(measurement.elapsed).cueDue &&
      cueCycle.current !== measurement.cycle
    ) {
      cueCycle.current = measurement.cycle;
      playBeatCue();
    }
  }, [step, measurement]);
  const send = (type, side) =>
    setMeasurement((s) => measure(s, { type, side }, performance.now()));
  useFootInput({
    enabled: measurement.status === 'active',
    bleGesture: step === 1 ? 'whole-foot-lift' : 'step',
    onPress: (side, input) => send(measurementInputType(step, 'press', input?.source), side),
    onRelease: (side, input) => send(measurementInputType(step, 'release', input?.source), side),
    onReset: () => send('reset'),
  });
  useEffect(() => {
    if (measurement.status === 'success') {
      const timer = setTimeout(() => latest.current(), 400);
      // 마지막 입력이 도달 직전이어도 원·소리가 도달 시점까지 이어집니다.
      const visualTimer =
        step === 3
          ? setInterval(() => {
              setMeasurement((s) => ({
                ...s,
                elapsed: performance.now() - s.started,
              }));
            }, 25)
          : null;
      return () => {
        clearTimeout(timer);
        if (visualTimer !== null) clearInterval(visualTimer);
      };
    }
    const timer = setInterval(
      () =>
        setMeasurement((s) => measure(s, { type: 'tick' }, performance.now())),
      25,
    );
    return () => clearInterval(timer);
  }, [measurement.status, step]);
  return measurement;
}
