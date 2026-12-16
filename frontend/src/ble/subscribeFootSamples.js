import { deviceConnection } from './connectionCheck.js';

const FRESH_MS = 1500;
const SIDES = ['left', 'right'];

// Keep packet identity per foot so status notifications do not replay samples.
export function createFootSampleTracker(onSample, onUnavailable = () => {}) {
  const seen = { left: null, right: null };
  const available = { left: false, right: false };
  return (snapshot, now, hidden = false) => {
    for (const side of SIDES) {
      const foot = snapshot[side];
      const fresh = !hidden && foot.status === 'connected' &&
        foot.lastPacketAt && now - Date.parse(foot.lastPacketAt) < FRESH_MS;
      if (!fresh) {
        seen[side] = null;
        if (available[side]) onUnavailable(side);
        available[side] = false;
        continue;
      }
      available[side] = true;
      if (!foot.latestPacket || seen[side] === foot.latestPacket) continue;
      seen[side] = foot.latestPacket;
      for (const sample of foot.latestPacket.samples)
        onSample(side, sample, foot.latestPacket.receivedAtMs + sample.offsetMs);
    }
  };
}

// Subscribe to every decoded BLE notification, independently for each foot.
export function subscribeFootSamples(onSample, onUnavailable = () => {}) {
  const track = createFootSampleTracker(onSample, onUnavailable);
  const update = () => track(deviceConnection.getState(), Date.now(), document.hidden);

  const unsubscribe = deviceConnection.subscribe(update);
  document.addEventListener('visibilitychange', update);
  const timer = window.setInterval(update, 250);
  update();
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', update);
    window.clearInterval(timer);
  };
}
