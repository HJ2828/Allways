import { useEffect, useRef, useState } from 'react';
import { advanceHold } from './holdClock.js';
import { createPartDetector } from '../../ble/gameInput.js';
import { createPitchHoldDetector } from '../../ble/imu.js';
import { getPitchHoldConfig } from '../../ble/imuCalibration.js';
import { subscribeFootSamples } from '../../ble/subscribeFootSamples.js';
import { deviceConnection } from '../../ble/connectionCheck.js';

// 앞꿈치·뒤꿈치 누르기 입력. 연결된 인솔의 압력 변화와 키보드·화면 입력을 함께 받습니다.
//   앞꿈치: W 또는 ↑ 키 / 뒤꿈치: S 또는 ↓ 키
//   화면: press를 넘긴 요소(발 안내 카드)를 누르고 있기
// 공통 훅 useFootInput()은 왼발(A)·오른발(L)의 디딤만 다루므로 부위 유지 입력은 여기서 처리합니다.
// 글자(event.key)가 아니라 키 자리(event.code)로 확인합니다.
// 한글 입력 상태에서는 S 키가 'ㄴ'이나 'Process'로 들어와서 글자로는 알아볼 수 없기 때문입니다.
export const FOOT_PART_KEYS = Object.freeze({
  forefoot: ['KeyW', 'ArrowUp'],
  heel: ['KeyS', 'ArrowDown'],
});

// part: 'forefoot' | 'heel'
// duration: 다 채워야 하는 시간(ms). 생략하면 끝없이 (누르고 있는지만 봄)
// onComplete: duration만큼 눌렀을 때 한 번 부름
// 손을 떼면 일반 단계는 진행이 멈추고, 제한 시간이 있는 단계는 바도 함께 줄어듭니다.
// idleLimit이 있으면 입력하지 않은 시간만 소모하며 0에서 onExpire를 한 번 부릅니다.
// resetKey: 이 값이 바뀌면 쌓인 시간을 0으로 (단계가 바뀔 때).
//   같은 부위 키를 계속 누르고 있으면 다음 단계에서도 이어서 쌓입니다. (입질 → 끌어올리기)
// 누름은 "지금 부위의 키"를 누르고 있을 때만 칩니다. 앞꿈치(W)를 누른 채 뒤꿈치 단계로 넘어가도
// 뒤꿈치로 치지 않습니다. 화면 카드 누름은 부위가 바뀌면 풀리므로 다시 눌러야 합니다.
// part가 null이면 입력을 받지 않습니다.
export function useFootPartHold({
  part,
  duration = Infinity,
  onComplete,
  resetKey,
  idleLimit = Infinity,
  onExpire,
}) {
  // 지금 눌려 있는 발 키(event.code) 목록. 부위와 상관없이 모두 기억해 둡니다.
  const [pressedCodes, setPressedCodes] = useState([]);
  const [pointerHolding, setPointerHolding] = useState(false);
  const [bleState, setBleState] = useState({ part: null, holding: false });
  const [clock, setClock] = useState({ elapsed: 0, remaining: idleLimit });
  const { elapsed, remaining } = clock;
  const onCompleteRef = useRef(onComplete);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    onCompleteRef.current = onComplete;
    onExpireRef.current = onExpire;
  });

  // 단계(resetKey)가 바뀌면 쌓인 시간을 0으로 (그리는 중에 바로 반영)
  const [lastKey, setLastKey] = useState(resetKey);
  if (lastKey !== resetKey) {
    setLastKey(resetKey);
    setClock({ elapsed: 0, remaining: idleLimit });
  }

  // 부위가 바뀌면 화면 카드 누름은 풀기 (다시 눌러야 새 부위로 침)
  const [lastPart, setLastPart] = useState(part);
  if (lastPart !== part) {
    setLastPart(part);
    setPointerHolding(false);
  }

  const partKeys = FOOT_PART_KEYS[part] ?? [];
  const keyHolding = pressedCodes.some((code) => partKeys.includes(code));
  const holding = Boolean(part) && (keyHolding || pointerHolding || (bleState.part === part && bleState.holding));

  useEffect(() => {
    if (!part) return undefined;
    const detectors = { left: null, right: null };
    const sync = () => {
      const state = deviceConnection.getState();
      const sides = ['left', 'right'].filter((side) =>
        state[side].status === 'connected' && state[side].latestPacket,
      );
      const nextHolding = sides.length > 0 && sides.every((side) => detectors[side]?.detector.active);
      setBleState((previous) => previous.part === part && previous.holding === nextHolding
        ? previous : { part, holding: nextHolding });
    };
    return subscribeFootSamples(
      (side, sample, atMs) => {
        const isLight = sample.pressure == null;
        const detector = detectors[side];
        const expectedType = isLight ? 'imu' : 'pressure';
        if (!detector || detector.type !== expectedType) {
          detectors[side] = {
            type: expectedType,
            detector: isLight
              ? createPitchHoldDetector(part, getPitchHoldConfig(side, part))
              : createPartDetector(part),
          };
        }
        detectors[side].detector.push(isLight ? sample : sample.pressure, atMs);
        sync();
      },
      (side) => {
        detectors[side] = null;
        sync();
      },
    );
  }, [part]);

  // 키보드: 발 키가 눌리고 떼지는 것을 모두 기록
  useEffect(() => {
    const footCodes = Object.values(FOOT_PART_KEYS).flat();
    const down = (event) => {
      if (!footCodes.includes(event.code)) return;
      event.preventDefault();
      setPressedCodes((prev) =>
        prev.includes(event.code) ? prev : [...prev, event.code],
      );
    };
    const up = (event) => {
      if (!footCodes.includes(event.code)) return;
      setPressedCodes((prev) => prev.filter((code) => code !== event.code));
    };
    // 창을 벗어나면 떼는 신호를 못 받으므로 모두 뗀 것으로
    const release = () => {
      setPressedCodes([]);
      setPointerHolding(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', release);
    };
  }, []);

  // 하나의 시계에서 누르는 시간과 입력 없는 시간을 계산해 성공·놓침 중복을 막습니다.
  useEffect(() => {
    if (!holding && !Number.isFinite(idleLimit)) return undefined;
    let frame;
    let last = performance.now();
    const tick = (now) => {
      const step = now - last;
      last = now;
      setClock((prev) => advanceHold(prev, holding, step, duration));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [holding, duration, idleLimit, resetKey]);

  const done = elapsed >= duration;
  useEffect(() => {
    if (done) onCompleteRef.current?.();
  }, [done]);

  const expired = remaining <= 0;
  useEffect(() => {
    if (expired) onExpireRef.current?.();
  }, [expired]);

  // 화면 누르기: 이 값을 누를 요소에 그대로 펼쳐 넣습니다. <button {...press}>
  const press = {
    onPointerDown: (event) => {
      if (!part) return;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setPointerHolding(true);
    },
    onPointerUp: () => setPointerHolding(false),
    onPointerCancel: () => setPointerHolding(false),
    onLostPointerCapture: () => setPointerHolding(false),
    onContextMenu: (event) => event.preventDefault(),
  };

  return {
    holding,
    elapsed,
    remaining,
    progress: Number.isFinite(duration) ? elapsed / duration : 0,
    press,
  };
}
