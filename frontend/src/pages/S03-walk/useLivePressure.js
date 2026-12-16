import { useEffect, useRef, useState } from 'react';
import { deviceConnection } from '../../ble/connectionCheck.js';
import { emptyFoot, nextFoot } from './livePressure.js';

const SIDES = ['left', 'right'];
const STALE_MS = 3000;

export function useLivePressure(paused) {
  const [feet, setFeet] = useState(() => ({ left: emptyFoot(), right: emptyFoot() }));
  const current = useRef(feet);
  const seen = useRef({ left: null, right: null });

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
          if (next[side].contact || next[side].trail.length)
            next = { ...next, [side]: emptyFoot() };
          continue;
        }

        if (!foot.latestPacket || foot.latestPacket === seen.current[side]) continue;
        seen.current[side] = foot.latestPacket;
        const updated = foot.latestPacket.samples.reduce(
          (state, sample) => nextFoot(state, sample, side, foot.footState?.thresholds),
          next[side],
        );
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

  return feet;
}
