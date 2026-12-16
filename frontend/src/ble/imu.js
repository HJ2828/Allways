const RAD_TO_DEG = 180 / Math.PI;

export const IMU_RULES = Object.freeze({
  calibrationSamples: 40,
  complementaryAlpha: 0.9,
  motionGyroDps: 12,
  settleGyroDps: 8,
  motionAccelerationDeltaG: 0.08,
  settleAccelerationDeltaG: 0.05,
  confirmMs: 80,
  pitchStartDeg: 12,
  pitchReleaseDeg: 8,
  liftStartDeg: 8,
  liftReleaseDeg: 4,
});

function validImu(sample) {
  const a = sample?.accelerometer;
  const g = sample?.gyroscope;
  return [a?.x, a?.z, g?.y].every(Number.isFinite);
}

function pitchFromAcceleration(accelerometer) {
  return Math.atan2(accelerometer.x, accelerometer.z) * RAD_TO_DEG;
}

function magnitude({ x = 0, y = 0, z = 0 }) {
  return Math.hypot(x, y, z);
}

function clampDeltaMs(atMs, previousAtMs) {
  if (!Number.isFinite(previousAtMs) || !Number.isFinite(atMs)) return 0.01;
  return Math.min(0.05, Math.max(0.001, (atMs - previousAtMs) / 1000));
}

// IMU에는 압력의 절대값이 없으므로, 연결 직후의 자세를 기준 자세로 잡고
// 가속도 pitch와 자이로 Y축을 보완 필터로 합칩니다.
export function createImuMotionDetector(options = {}) {
  const config = { ...IMU_RULES, ...options };
  const fixedNeutral = Number.isFinite(options.neutralPitchDeg) ? options.neutralPitchDeg : null;
  let calibrationCount = fixedNeutral === null ? 0 : config.calibrationSamples;
  let neutralSum = 0;
  let gyroBiasSum = 0;
  let neutral = fixedNeutral ?? 0;
  let filteredPitch = null;
  let gyroBias = 0;
  let previousAtMs = null;
  let status = 'down';
  let pendingStatus = null;
  let pendingSince = null;

  const reset = () => {
    calibrationCount = fixedNeutral === null ? 0 : config.calibrationSamples;
    neutralSum = 0;
    gyroBiasSum = 0;
    neutral = fixedNeutral ?? 0;
    filteredPitch = null;
    gyroBias = 0;
    previousAtMs = null;
    status = 'down';
    pendingStatus = null;
    pendingSince = null;
  };

  const push = (sample, atMs = performance.now()) => {
    if (!validImu(sample)) return null;
    const accelPitch = pitchFromAcceleration(sample.accelerometer);
    const gyroY = sample.gyroscope.y;
    const accelMagnitude = magnitude(sample.accelerometer);
    const dt = clampDeltaMs(atMs, previousAtMs);
    previousAtMs = atMs;

    if (filteredPitch == null) filteredPitch = accelPitch;
    filteredPitch = config.complementaryAlpha * (filteredPitch + (gyroY - gyroBias) * dt)
      + (1 - config.complementaryAlpha) * accelPitch;

    if (calibrationCount < config.calibrationSamples) {
      calibrationCount += 1;
      neutralSum += accelPitch;
      gyroBiasSum += gyroY;
      neutral = fixedNeutral ?? neutralSum / calibrationCount;
      gyroBias = gyroBiasSum / calibrationCount;
      if (calibrationCount === config.calibrationSamples) filteredPitch = neutral;
      return null;
    }

    const pitchDelta = Math.abs(accelPitch - neutral);
    const moving = pitchDelta >= config.liftStartDeg
      || (Math.abs(gyroY - gyroBias) >= config.motionGyroDps * 1.5
        && Math.abs(accelMagnitude - 1) >= config.motionAccelerationDeltaG * 1.5);
    const settled = pitchDelta <= config.liftReleaseDeg
      && Math.abs(gyroY - gyroBias) <= config.settleGyroDps
      && Math.abs(accelMagnitude - 1) <= config.settleAccelerationDeltaG;
    const candidate = status === 'down' && moving
      ? 'up'
      : status === 'up' && settled
        ? 'down'
        : null;

    if (!candidate) {
      pendingStatus = null;
      pendingSince = null;
      return null;
    }
    if (pendingStatus !== candidate) {
      pendingStatus = candidate;
      pendingSince = atMs;
      return null;
    }
    if (atMs - pendingSince < config.confirmMs) return null;

    status = candidate;
    pendingStatus = null;
    pendingSince = null;
    return status === 'down' ? 'press' : 'release';
  };

  return {
    push,
    reset,
    get active() { return status === 'down'; },
    get status() { return status; },
    get calibrated() { return calibrationCount >= config.calibrationSamples; },
    get relativePitchDeg() { return filteredPitch == null ? null : filteredPitch - neutral; },
  };
}

// 게임·걷기에서 사용하는 한 걸음 상태머신입니다.
// 단순히 움직였다가 멈춘 것을 걸음으로 세지 않고, 발 들림과 중립 복귀의 순서를 요구합니다.
export function createImuStepDetector(options = {}) {
  const config = {
    ...IMU_RULES,
    minFlightMs: 120,
    maxFlightMs: 1500,
    cooldownMs: 280,
    ...options,
  };
  const fixedNeutral = Number.isFinite(options.neutralPitchDeg) ? options.neutralPitchDeg : null;
  let calibrationCount = fixedNeutral === null ? 0 : config.calibrationSamples;
  let neutralSum = 0;
  let neutral = fixedNeutral ?? 0;
  let state = 'grounded';
  let liftStartedAt = null;
  let pendingLiftAt = null;
  let cooldownUntil = 0;

  const reset = () => {
    calibrationCount = fixedNeutral === null ? 0 : config.calibrationSamples;
    neutralSum = 0;
    neutral = fixedNeutral ?? 0;
    state = 'grounded';
    liftStartedAt = null;
    pendingLiftAt = null;
    cooldownUntil = 0;
  };

  const push = (sample, atMs = performance.now()) => {
    if (!validImu(sample)) return null;
    const accelPitch = pitchFromAcceleration(sample.accelerometer);
    const accelRoll = Math.atan2(sample.accelerometer.y, sample.accelerometer.z) * RAD_TO_DEG;
    const gyroY = sample.gyroscope.y;
    const accelMagnitude = magnitude(sample.accelerometer);
    if (calibrationCount < config.calibrationSamples) {
      calibrationCount += 1;
      neutralSum += accelPitch;
      neutral = fixedNeutral ?? neutralSum / calibrationCount;
      return null;
    }

    const pitchDelta = accelPitch - neutral;
    const rollDelta = Math.abs(accelRoll);
    const pitchMagnitude = Math.abs(pitchDelta);
    const isPitchMotion = pitchMagnitude >= config.liftStartDeg
      && pitchMagnitude >= rollDelta * 0.7;
    if (atMs < cooldownUntil) return null;

    if (state === 'grounded') {
      if (!isPitchMotion) {
        pendingLiftAt = null;
        return null;
      }
      pendingLiftAt ??= atMs;
      if (atMs - pendingLiftAt >= config.confirmMs) {
        state = 'lifted';
        liftStartedAt = pendingLiftAt;
        pendingLiftAt = null;
      }
      return null;
    }

    const flightMs = atMs - liftStartedAt;
    const nearNeutral = pitchMagnitude <= config.liftReleaseDeg;
    const nearReturn = pitchMagnitude <= Math.max(config.liftReleaseDeg * 2, 8);
    const landingImpulse = Math.abs(accelMagnitude - 1) >= 0.12 || Math.abs(gyroY) >= 18;
    if (flightMs > config.maxFlightMs) {
      state = 'grounded';
      liftStartedAt = null;
      cooldownUntil = atMs + config.cooldownMs;
      return null;
    }
    // 라이트 버전은 압력센서가 없으므로 착지 충격을 확인할 수 없다.
    // 발을 든 뒤 기준 자세로 돌아온 순간을 내려놓음으로 추정한다.
    if (flightMs >= config.minFlightMs && (nearNeutral || (nearReturn && landingImpulse))) {
      state = 'grounded';
      liftStartedAt = null;
      cooldownUntil = atMs + config.cooldownMs;
      return 'press';
    }
    return null;
  };

  return {
    push,
    reset,
    get calibrated() { return calibrationCount >= config.calibrationSamples; },
    get state() { return state; },
  };
}

export function createPitchHoldDetector(part, options = {}) {
  const config = { ...IMU_RULES, ...options };
  const direction = options.pitchDirection ?? (part === 'forefoot' ? 1 : -1);
  let calibrationCount = 0;
  let neutralSum = 0;
  let gyroBiasSum = 0;
  let neutral = 0;
  const fixedNeutral = Number.isFinite(options.neutralPitchDeg) ? options.neutralPitchDeg : null;
  let gyroBias = 0;
  let filteredPitch = null;
  let previousAtMs = null;
  let active = false;

  const reset = () => {
    calibrationCount = 0;
    neutralSum = 0;
    gyroBiasSum = 0;
    neutral = 0;
    gyroBias = 0;
    filteredPitch = null;
    previousAtMs = null;
    active = false;
  };

  const push = (sample, atMs = performance.now()) => {
    if (!validImu(sample)) return active;
    const accelPitch = pitchFromAcceleration(sample.accelerometer);
    const gyroY = sample.gyroscope.y;
    const dt = clampDeltaMs(atMs, previousAtMs);
    previousAtMs = atMs;
    if (filteredPitch == null) filteredPitch = accelPitch;
    filteredPitch = config.complementaryAlpha * (filteredPitch + (gyroY - gyroBias) * dt)
      + (1 - config.complementaryAlpha) * accelPitch;

    if (calibrationCount < config.calibrationSamples) {
      calibrationCount += 1;
      neutralSum += accelPitch;
      gyroBiasSum += gyroY;
      neutral = fixedNeutral ?? neutralSum / calibrationCount;
      gyroBias = gyroBiasSum / calibrationCount;
      if (calibrationCount === config.calibrationSamples) filteredPitch = neutral;
      active = false;
      return active;
    }

    const relativePitch = (filteredPitch - neutral) * direction;
    if (!active && relativePitch >= config.pitchStartDeg) active = true;
    if (active && relativePitch <= config.pitchReleaseDeg) active = false;
    return active;
  };

  return {
    push,
    reset,
    get active() { return active; },
    get calibrated() { return calibrationCount >= config.calibrationSamples; },
    get relativePitchDeg() { return filteredPitch == null ? null : (filteredPitch - neutral) * direction; },
  };
}
