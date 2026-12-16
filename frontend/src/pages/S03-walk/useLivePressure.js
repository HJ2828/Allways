import { useEffect, useRef, useState } from 'react';
import { deviceConnection } from '../../ble/connectionCheck.js';
import { createImuMotionDetector } from '../../ble/imu.js';
import { emptyFoot, nextFoot, nextImuFoot } from './livePressure.js';

const SIDES = ['left', 'right'];
const STALE_MS = 3000;

export function useLivePressure(paused) {
  const [feet, setFeet] = useState(() => ({ left: emptyFoot(), right: emptyFoot() }));
  const current = useRef(feet);
  const seen = useRef({ left: null, right: null });
  // 실시간 화면은 현재 착용 자세를 기준으로 다시 잡는다.
  // 내 걸음 만들기의 저장 자세를 재사용하면 착용 각도 차이로 정지 상태가 들림으로 오인될 수 있다.
  const imuDetector = () => createImuMotionDetector();
  const imuDetectors = useRef({ left: imuDetector('left'), right: imuDetector('right') });

  useEffect(() => {
    if (paused) return undefined;

    const update = () => {
      const snapshot = deviceConnection.getState();
      const now = Date.now();
      let next = current.current;

      for (const side of SIDES) {
        const foot = snapshot[side];
        const fresh = foot.status === 'connected' &&
          foot.lastPacketAt && now - Date.parse(foot.lastPacketAt) < STALE_MS;

        if (!fresh) {
          seen.current[side] = null;
          imuDetectors.current[side] = imuDetector(side);
          if (next[side].contact || next[side].trail.length)
            next = { ...next, [side]: emptyFoot() };
          continue;
        }

        if (!foot.latestPacket || foot.latestPacket === seen.current[side]) continue;
        seen.current[side] = foot.latestPacket;
        const isLight = foot.latestPacket.kind === 'clip';
        if (!isLight) imuDetectors.current[side] = imuDetector(side);
        const receivedAt = Date.now();
        const updated = foot.latestPacket.samples.reduce((state, sample, index) => (
          isLight
            ? nextImuFoot(state, imuDetectors.current[side], sample, receivedAt + index * 20)
            : nextFoot(state, sample, side, foot.footState?.thresholds)
        ), next[side]);
        next = { ...next, [side]: updated };
      }

      if (next !== current.current) {
        current.current = next;
        setFeet(next);
      }
    };

    const unsubscribe = deviceConnection.subscribe(update);
    update();
    const timer = window.setInterval(update, 500);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [paused]);

  return {
    ...feet,
    isLight: feet.left.mode === 'light' || feet.right.mode === 'light',
  };
}
