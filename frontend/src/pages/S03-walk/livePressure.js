const CENTERS = {
  left: { heel: [42, 102], forefootOuter: [30, 51], forefootInner: [53, 34] },
  right: { heel: [42, 102], forefootOuter: [53, 51], forefootInner: [30, 34] },
};
const PARTS = ['heel', 'forefootOuter', 'forefootInner'];
const EMPTY = { heel: 0, forefootOuter: 0, forefootInner: 0 };

export function pressureLevel(value) {
  if (!Number.isFinite(value) || value < 50) return 0;
  return Math.min(5, Math.max(1, Math.ceil(value / 819)));
}

export function emptyFoot() {
  return { contact: false, pressure: { ...EMPTY }, levels: { ...EMPTY }, dot: null, trail: [], phase: '발이 들렸어요' };
}

export function nextImuFoot(previous, detector, sample, atMs) {
  detector.push(sample, atMs);
  const contact = detector.calibrated && detector.active;
  return {
    ...previous,
    contact,
    pressure: { ...EMPTY },
    levels: { ...EMPTY },
    dot: null,
    trail: [],
    phase: contact ? '발이 닿아 있어요' : '발이 올라가 있어요',
    mode: 'light',
  };
}

export function nextFoot(previous, sample, side, thresholds) {
  const raw = sample.pressure;
  if (!raw) return previous;
  const contact = PARTS.some((part) => raw[part] >= (thresholds?.[part] ?? 50));
  if (!contact) {
    return { ...previous, contact: false, pressure: { ...EMPTY }, levels: { ...EMPTY }, dot: null, phase: '발이 들렸어요' };
  }
  const total = PARTS.reduce((sum, part) => sum + raw[part], 0);
  const dot = [0, 1].map((axis) =>
    PARTS.reduce((sum, part) => sum + raw[part] * CENTERS[side][part][axis], 0) / total,
  );
  const trail = previous.contact ? [...previous.trail] : [];
  const last = trail.at(-1);
  if (!last || Math.hypot(dot[0] - last[0], dot[1] - last[1]) >= 1.5)
    trail.push(dot);
  if (trail.length > 30) trail.shift();
  const strongest = PARTS.reduce((best, part) => raw[part] > raw[best] ? part : best, PARTS[0]);
  return {
    contact: true,
    pressure: raw,
    levels: Object.fromEntries(PARTS.map((part) => [part, pressureLevel(raw[part])])),
    dot,
    trail,
    phase: strongest === 'heel' ? '뒤꿈치에 닿아 있어요' : strongest === 'forefootOuter' ? '바깥쪽 앞발에 닿아 있어요' : '안쪽 앞발에 닿아 있어요',
    mode: 'standard',
  };
}
