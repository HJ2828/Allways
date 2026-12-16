import { ble } from '../ble/index.js';
import { R_OHM } from '../ble/config.js';
import { toGroup } from '../ble/decoder.js';

const SIDES = ['left', 'right'];
const CHANNELS = Object.keys(R_OHM);
const LIFT_SIDE = { 'lift-left': 'left', 'lift-right': 'right' };

// [확인 필요] 기존 BLE 걸음 판정 기준을 초기값으로 사용합니다.
// 패킷 공백은 BLE 기기 화면이 수신 여부를 표시하는 1초 기준을 사용합니다.
export const CALIBRATION_RULES = Object.freeze({
  maxRotationDps: 30,
  minStandIncreaseUs: 60,
  maxSampleGapMs: 1000,
});

function median(values) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2;
}

export function measureCalibrationStep(
  stepId,
  durationMs,
  { signal, connection = ble, now = () => performance.now() } = {},
) {
  const measuredSides = stepId === 'stand' ? SIDES : [LIFT_SIDE[stepId]];
  const bothConnected = () => {
    const snapshot = connection.getSnapshot();
    return SIDES.every((side) => snapshot[side].status === 'connected');
  };

  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ reason: 'cancelled' });
      return;
    }
    if (!bothConnected()) {
      resolve({ reason: 'connection' });
      return;
    }

    const startedAt = now();
    const readings = { left: [], right: [] };
    const lastSample = { left: startedAt, right: startedAt };

    const finish = (result) => {
      clearTimeout(timer);
      offConnection();
      offSamples();
      signal?.removeEventListener('abort', cancel);
      resolve(result);
    };
    const cancel = () => finish({ reason: 'cancelled' });
    const offConnection = connection.subscribe(() => {
      if (!bothConnected()) finish({ reason: 'connection' });
    });

    const offSamples = connection.onSamples((side, samples) => {
      const receivedAt = now();
      if (receivedAt - startedAt > durationMs) return;

      for (const { p, gyr } of samples) {
        if (p?.length !== 3 || gyr?.length !== 3) continue;
        if (!p.every(Number.isFinite) || !gyr.every(Number.isFinite)) continue;
        if (Math.hypot(...gyr) >= CALIBRATION_RULES.maxRotationDps) {
          finish({ reason: 'motion' });
          return;
        }
        if (receivedAt - lastSample[side] > CALIBRATION_RULES.maxSampleGapMs) {
          finish({ reason: 'samples' });
          return;
        }
        lastSample[side] = receivedAt;

        if (measuredSides.includes(side)) readings[side].push(toGroup(p));
      }
    });

    const timer = setTimeout(() => {
      if (
        SIDES.some(
          (side) =>
            startedAt + durationMs - lastSample[side] >
            CALIBRATION_RULES.maxSampleGapMs,
        ) ||
        measuredSides.some((side) => readings[side].length < 2)
      ) {
        finish({ reason: 'samples' });
        return;
      }
      const medians = measuredSides.map((side) => [
        side,
        Object.fromEntries(
          CHANNELS.map((channel) => [
            channel,
            median(readings[side].map((reading) => reading[channel])),
          ]),
        ),
      ]);
      finish({ readings: Object.fromEntries(medians) });
    }, durationMs);

    signal?.addEventListener('abort', cancel, { once: true });
  });
}

/**
 * @returns {import('./types.js').StandingCalibrationChannel[] | null}
 */
export function standingCalibrationChannels(zero, stand) {
  const hasLoad = SIDES.every((side) =>
    CHANNELS.some(
      (channel) =>
        stand[side][channel] - zero[side][channel] >=
        CALIBRATION_RULES.minStandIncreaseUs,
    ),
  );
  if (!hasLoad) return null;

  return SIDES.flatMap((side) =>
    CHANNELS.map((channel) => ({
      side,
      channel,
      rOhm: R_OHM[channel],
      gZeroUs: zero[side][channel],
      gStandUs: stand[side][channel],
    })),
  );
}
