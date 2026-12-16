const CONFIRM_MS = 100;

function confirm(state, wanted, atMs) {
  if (!wanted) {
    state.pending = null;
    return false;
  }
  if (state.pending !== wanted) {
    state.pending = wanted;
    state.pendingAt = atMs;
    return false;
  }
  if (atMs - state.pendingAt < CONFIRM_MS) return false;
  state.pending = null;
  return true;
}

const values = (pressure) => [pressure.heel, pressure.forefootInner, pressure.forefootOuter];
const sum = (channels) => channels.reduce((total, value) => total + value, 0);

// A press is a landing and a release is a whole-foot lift.
export function createStepDetector() {
  const state = { reference: null, down: true, low: 0, pending: null, pendingAt: 0 };
  return {
    push(pressure, atMs) {
      if (!pressure) return null;
      const channels = values(pressure);
      const total = sum(channels);
      if (state.reference === null) {
        state.reference = channels;
        state.down = total >= 3500;
        state.low = total;
        return null;
      }
      const referenceTotal = sum(state.reference);
      if (state.down) {
        const unloadedChannels = channels.filter((value, index) =>
          state.reference[index] >= 300 && value <= state.reference[index] * 0.6
        ).length;
        const lifted = referenceTotal >= 2000 &&
          total <= referenceTotal * 0.45 &&
          referenceTotal - total >= 1500 && unloadedChannels >= 2;
        if (confirm(state, lifted ? 'release' : null, atMs)) {
          state.down = false;
          state.low = total;
          return 'release';
        }
        if (!lifted) state.reference = channels.map((value, index) => Math.max(value, state.reference[index]));
        return null;
      }
      state.low = Math.min(state.low, total);
      const landed = total >= Math.max(2500, referenceTotal * 0.72, state.low + 1500);
      if (confirm(state, landed ? 'press' : null, atMs)) {
        state.down = true;
        state.reference = channels;
        return 'press';
      }
      return null;
    },
    get active() { return state.down && state.reference !== null; },
  };
}

// Preparation step 1 holds both entire feet clear of the floor.
export function createWholeFootLiftDetector() {
  const step = createStepDetector();
  let seen = false;
  return {
    push(pressure, atMs) {
      if (pressure) seen = true;
      const event = step.push(pressure, atMs);
      return event === 'release' ? 'press' : event === 'press' ? 'release' : null;
    },
    get active() { return seen && !step.active; },
  };
}

export function createPartDetector(part) {
  const state = { baseline: null, share: 0, active: false, pending: null, pendingAt: 0 };
  return {
    push(pressure, atMs) {
      if (!pressure) return false;
      const front = pressure.forefootInner + pressure.forefootOuter;
      const value = part === 'heel' ? pressure.heel : front;
      const share = value / Math.max(front + pressure.heel, 1);
      if (state.baseline === null) {
        state.baseline = value;
        state.share = share;
        return false;
      }
      const increase = value - state.baseline;
      const shifted = share - state.share;
      if (!state.active) {
        const pressed = value >= 150 && (
          increase >= Math.max(300, state.baseline * 0.25) ||
          (value >= state.baseline * 0.8 && shifted >= 0.1)
        );
        if (confirm(state, pressed ? 'press' : null, atMs)) state.active = true;
      } else {
        const released = increase < Math.max(90, state.baseline * 0.08) && shifted < 0.04;
        if (confirm(state, released ? 'release' : null, atMs)) state.active = false;
      }
      return state.active;
    },
    get active() { return state.active; },
  };
}
