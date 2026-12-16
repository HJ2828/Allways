const DEFAULT_RULES = Object.freeze({
  contactRatio: 0.25,
  minimumPressure: 50,
  walkingGyroDps: 30,
  walkingHoldMs: 600,
});

const EMPTY_PRESSURE = Object.freeze({
  heel: 0,
  forefootInner: 0,
  forefootOuter: 0,
});

function contactLabel(contact) {
  if (contact.heel && contact.forefoot) return '모두 닿고 있어요';
  if (contact.heel) return '뒤꿈치가 닿고 있어요';
  if (contact.forefoot) return '앞꿈치가 닿고 있어요';
  return '발을 들고 있어요';
}

export function createFootStateAnalyzer(rules = {}) {
  const options = { ...DEFAULT_RULES, ...rules };
  let maximum = { ...EMPTY_PRESSURE };
  let previousContact = { heel: false, forefoot: false };
  let lastMotionAt = null;

  function push(sample, atMs = Date.now()) {
    const pressure = sample.pressure ?? EMPTY_PRESSURE;
    maximum = {
      heel: Math.max(maximum.heel, pressure.heel),
      forefootInner: Math.max(maximum.forefootInner, pressure.forefootInner),
      forefootOuter: Math.max(maximum.forefootOuter, pressure.forefootOuter),
    };

    const threshold = {
      heel: Math.max(options.minimumPressure, maximum.heel * options.contactRatio),
      forefootInner: Math.max(
        options.minimumPressure,
        maximum.forefootInner * options.contactRatio,
      ),
      forefootOuter: Math.max(
        options.minimumPressure,
        maximum.forefootOuter * options.contactRatio,
      ),
    };
    const contact = {
      heel: pressure.heel >= threshold.heel,
      forefoot:
        pressure.forefootInner >= threshold.forefootInner ||
        pressure.forefootOuter >= threshold.forefootOuter,
    };
    const gyroMagnitude = Math.sqrt(
      sample.gyroscope.x ** 2 +
        sample.gyroscope.y ** 2 +
        sample.gyroscope.z ** 2,
    );
    const changed =
      contact.heel !== previousContact.heel ||
      contact.forefoot !== previousContact.forefoot;
    if (changed || gyroMagnitude >= options.walkingGyroDps)
      lastMotionAt = atMs;
    previousContact = contact;

    const walking =
      contact.heel || contact.forefoot
        ? lastMotionAt != null && atMs - lastMotionAt <= options.walkingHoldMs
        : false;
    const activity = walking ? 'walking' : contact.heel || contact.forefoot ? 'standing' : 'lifted';

    return {
      contact,
      contactLabel: contactLabel(contact),
      activity,
      activityLabel:
        activity === 'walking'
          ? '걷고 있어요'
          : activity === 'standing'
            ? '가만히 있어요'
            : '발을 들고 있어요',
      gyroMagnitude,
      thresholds: threshold,
      maximum,
      pressure,
      atMs,
    };
  }

  return { push, reset: () => { maximum = { ...EMPTY_PRESSURE }; previousContact = { heel: false, forefoot: false }; lastMotionAt = null; } };
}
