const STORAGE_KEY = 'allways.my-walk.imu-calibration.v1';
const SIDES = ['left', 'right'];

const emptySide = () => ({ neutralPitchDeg: null, neutralRollDeg: null, liftPitchDeg: null, forefootPitchDeg: null, heelPitchDeg: null, outerPitchDeg: null, outerRollDeg: null });

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function imuPitch(sample) {
  const x = sample?.acc?.[0] ?? sample?.accelerometer?.x;
  const z = sample?.acc?.[2] ?? sample?.accelerometer?.z;
  return Number.isFinite(x) && Number.isFinite(z) ? Math.atan2(x, z) * 180 / Math.PI : null;
}

export function imuRoll(sample) {
  const y = sample?.acc?.[1] ?? sample?.accelerometer?.y;
  const z = sample?.acc?.[2] ?? sample?.accelerometer?.z;
  return Number.isFinite(y) && Number.isFinite(z) ? Math.atan2(y, z) * 180 / Math.PI : null;
}

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return { left: { ...emptySide(), ...saved?.left }, right: { ...emptySide(), ...saved?.right } };
  } catch {
    return { left: emptySide(), right: emptySide() };
  }
}

let calibration = { left: emptySide(), right: emptySide() };
if (typeof localStorage !== 'undefined') calibration = read();

export function clearImuCalibration() {
  calibration = { left: emptySide(), right: emptySide() };
  if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
}

export function getImuCalibration(side) {
  return calibration[side] ?? emptySide();
}

export function saveImuPose(side, pose, samples) {
  if (!SIDES.includes(side)) return false;
  const pitch = median(samples.map(imuPitch));
  const roll = median(samples.map(imuRoll));
  if (!Number.isFinite(pitch) && !Number.isFinite(roll)) return false;
  calibration = { ...calibration, [side]: { ...calibration[side], [`${pose}PitchDeg`]: pitch, [`${pose}RollDeg`]: roll } };
  if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(calibration));
  return true;
}

export function saveImuNeutral(samplesBySide) {
  let changed = false;
  for (const side of SIDES) {
    const value = median((samplesBySide[side] ?? []).map(imuPitch));
    const roll = median((samplesBySide[side] ?? []).map(imuRoll));
    if (!Number.isFinite(value) && !Number.isFinite(roll)) continue;
    calibration = { ...calibration, [side]: { ...calibration[side], neutralPitchDeg: value, neutralRollDeg: roll } };
    changed = true;
  }
  if (changed && typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(calibration));
  return changed;
}

export function getPitchHoldConfig(side, part) {
  const saved = getImuCalibration(side);
  const neutral = saved.neutralPitchDeg ?? 0;
  const target = part === 'forefoot' ? saved.forefootPitchDeg : saved.heelPitchDeg;
  if (!Number.isFinite(target)) return {};
  const distance = Math.abs(target - neutral);
  const direction = target >= neutral ? 1 : -1;
  return {
    neutralPitchDeg: neutral,
    pitchStartDeg: Math.max(6, distance * 0.45),
    pitchReleaseDeg: Math.max(3, distance * 0.25),
    pitchDirection: direction,
  };
}

export function getImuMotionConfig(side) {
  const saved = getImuCalibration(side);
  const neutral = saved.neutralPitchDeg;
  const lift = saved.liftPitchDeg;
  const distance = Number.isFinite(neutral) && Number.isFinite(lift)
    ? Math.abs(lift - neutral)
    : 0;
  return {
    neutralPitchDeg: neutral,
    liftStartDeg: Math.max(8, distance * 0.5),
    liftReleaseDeg: Math.max(4, distance * 0.25),
  };
}

export function getImuCalibrationSnapshot() {
  return JSON.parse(JSON.stringify(calibration));
}
