import { seoulDate } from './dates.js';
import { R_OHM, SYNC_INTERVAL_MS } from './config.js';
import { createStepDetector } from './steps.js';

// 걸음 판정 결과를 20초마다(또는 끊길 때) 묶어 서버 API-07(POST /sync)로 보냅니다. 원시값은 보내지 않습니다.
//
// - 세션은 발마다 따로 만듭니다. 서버는 세션의 devices를 처음 값으로 고정하는데, 왼발·오른발을 따로 연결하므로
//   한 세션에 묶으면 두 번째 발이 붙을 때 충돌(409)이 나기 때문입니다.
// - 배치는 먼저 큐(IndexedDB)에 넣고 나서 보냅니다. 재전송은 같은 batch_id·같은 내용입니다.
// - 로그인한 시연자(tester)이고 서버 모드일 때만 보내고 큐에도 넣습니다. 그 밖에는 걸음 수만 셉니다.
// - 한 발의 연결이 끊기거나 사용자가 끊으면 그 세션을 닫는 배치(ended_at)를 보냅니다.
// - covered_from/covered_to는 보내지 않습니다. 직전 걸음은 다음 닿음에서야 확정돼서 범위를 정하면 어긋납니다.
const SIDE_CODE = { left: 'L', right: 'R' };
const STATS_KEY = 'allways.ble.sync.v1';
const PERMANENT = new Set([400, 403, 404, 409, 422]); // 다시 보내도 같은 결과 → 큐에서 빼고 건너뜀
const iso = (ms) => new Date(ms).toISOString();
const finite = (v) => (Number.isFinite(v) ? v : null);

export function toWireStep(step) {
  return {
    side: step.side,
    step_no: step.stepNo,
    contact_at: iso(step.contactAt),
    stance_ms: step.stanceMs,
    swing_ms: step.swingMs,
    stride_ms: step.strideMs,
    is_valid: step.isValid,
    strike_type: step.strikeType,
    peak_h_us: finite(step.peak.h),
    peak_m1_us: finite(step.peak.m1),
    peak_m5_us: finite(step.peak.m5),
    contact_h_sum_us: finite(step.sum.h),
    contact_m1_sum_us: finite(step.sum.m1),
    contact_m5_sum_us: finite(step.sum.m5),
  };
}

const emptyStats = (date) => ({
  date,
  // valid: 화면의 "오늘 걸음", 서버로 보내는 유효 걸음(is_valid), 서버 walks/today 가 세는 걸음이 모두 같은 정의입니다.
  // total: 범위 밖·마지막 걸음까지 포함해 판정한 걸음
  steps: {
    left: { total: 0, valid: 0 },
    right: { total: 0, valid: 0 },
  },
  sent: 0,
  duplicates: 0,
  rejected: 0,
  lastUploadAt: null,
  lastError: null,
});

export function createSyncManager({
  ble,
  queue,
  send, // async (body) => 서버 응답. 실패하면 status가 있는 오류를 던짐
  getParticipant, // () => { pseudonym } | null  (업로드할 수 있는 로그인 상태일 때만 값)
  getDashboardVersion, // async () => string
  isTestMode = () => false, // true 이면 세션·묶음을 만들지 않고 보내지도 않음 (시험 동작이 서버 기록에 섞이지 않게)
  storage = globalThis.localStorage,
  now = Date.now,
  uuid = () => crypto.randomUUID(),
  intervalMs = SYNC_INTERVAL_MS,
  r = R_OHM,
}) {
  const feet = {
    left: {
      detector: createStepDetector('left'),
      connectedAt: null,
      session: null,
      device: null,
      buffer: { steps: [], events: [] },
      gapAt: null,
      prev: 'idle',
    },
    right: {
      detector: createStepDetector('right'),
      connectedAt: null,
      session: null,
      device: null,
      buffer: { steps: [], events: [] },
      gapAt: null,
      prev: 'idle',
    },
  };
  let stats = load();
  let pending = 0;
  let timer = null;
  let draining = false;
  let snapshot = view();
  const listeners = new Set();

  function load() {
    try {
      const saved = JSON.parse(storage?.getItem(STATS_KEY) ?? 'null');
      if (saved?.date === seoulDate(now()))
        return { ...emptyStats(saved.date), ...saved };
      return {
        ...emptyStats(seoulDate(now())),
        lastUploadAt: saved?.lastUploadAt ?? null,
      };
    } catch {
      return emptyStats(seoulDate(now()));
    }
  }
  function view() {
    return { ...stats, steps: structuredClone(stats.steps), pending };
  }
  function changed() {
    if (stats.date !== seoulDate(now())) {
      stats = {
        ...emptyStats(seoulDate(now())),
        lastUploadAt: stats.lastUploadAt,
      };
    }
    try {
      storage?.setItem(STATS_KEY, JSON.stringify(stats));
    } catch {
      // 저장 공간이 없어도 화면 숫자는 계속 보여 줍니다.
    }
    snapshot = view();
    for (const fn of listeners) fn();
  }
  const refreshPending = async () => {
    pending = await queue.count().catch(() => pending);
    changed();
  };

  const startTimer = () => {
    timer ??= setInterval(() => tick().catch(() => {}), intervalMs);
  };
  const stopTimerIfIdle = () => {
    const active = Object.values(feet).some((f) =>
      ['connected', 'reconnecting'].includes(f.prev),
    );
    if (!active && pending === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  function addSteps(side, steps) {
    if (!steps.length) return;
    const foot = feet[side];
    for (const step of steps) {
      stats.steps[side].total++;
      if (step.isValid) stats.steps[side].valid++;
    }
    if (getParticipant()) foot.buffer.steps.push(...steps.map(toWireStep));
    changed();
  }

  function addEvent(side, type, detail = null) {
    if (!getParticipant()) return;
    feet[side].buffer.events.push({
      client_event_id: uuid(),
      event_type: type,
      side: SIDE_CODE[side],
      occurred_at: iso(now()),
      detail,
    });
  }

  function deviceSnapshot(side, info) {
    const fmt = info?.packetFmt;
    return {
      side: SIDE_CODE[side],
      firmware_version: info?.firmwareCode ?? null,
      packet_format:
        fmt == null ? null : '0x' + fmt.toString(16).padStart(2, '0'),
      sample_rate_hz: info?.sampleRateHz ?? null,
      r_h_ohm: r.H,
      r_m1_ohm: r.M1,
      r_m5_ohm: r.M5,
    };
  }

  // 연결 상태가 바뀔 때마다 발마다 확인합니다.
  function onConnection() {
    const snap = ble.getSnapshot();
    for (const side of ['left', 'right']) {
      const foot = feet[side];
      const status = snap[side].status;
      const was = foot.prev;
      if (status === was) continue;
      foot.prev = status;
      const live = (s) => s === 'connected' || s === 'reconnecting';
      if (status === 'connected' && !live(was)) {
        // 새 연결: 판정과 세션을 새로 시작. started_at은 첫 패킷보다 앞서도록 2초 여유를 둡니다.
        foot.detector = createStepDetector(side);
        foot.connectedAt = now() - 2000;
        foot.device = deviceSnapshot(side, snap[side].info);
        foot.session = null;
        startTimer();
      } else if (status === 'reconnecting' && was === 'connected') {
        addSteps(side, foot.detector.interrupt());
        foot.gapAt = now();
      } else if (status === 'connected' && was === 'reconnecting') {
        addEvent(side, 'gap', {
          gap_ms: Math.max(0, now() - (foot.gapAt ?? now())),
        });
        addEvent(side, 'reconnect');
        foot.gapAt = null;
      } else if (!live(status) && live(was)) {
        addSteps(side, foot.detector.interrupt());
        closeSide(side).catch(() => {});
      }
    }
  }

  function onSamples(side, samples, lost) {
    const foot = feet[side];
    if (!foot) return;
    addSteps(side, foot.detector.push(samples, lost));
  }

  async function makeBatch(side, trigger, final) {
    const foot = feet[side];
    const participant = getParticipant();
    if (!participant || isTestMode()) {
      // 로그아웃 또는 시험 모드: 모은 걸음을 버립니다 (나중에 올라가지 않게)
      foot.buffer = { steps: [], events: [] };
      return null;
    }
    const { steps, events } = foot.buffer;
    if (!steps.length && !events.length && !(final && foot.session?.queued))
      return null;
    if (!foot.session) {
      const version = String(await getDashboardVersion()).slice(0, 20);
      if (version === 'unknown' && !final) return null; // 서버 설정을 아직 못 받음. 다음 주기에 다시 시도
      foot.session = {
        id: uuid(),
        participant: participant.pseudonym,
        startedAt: iso(foot.connectedAt ?? now() - 2000),
        version,
        queued: false,
      };
    }
    if (foot.session.participant !== participant.pseudonym) {
      // 로그인한 사람이 바뀌었으면 이 세션은 더 보내지 않습니다.
      foot.buffer = { steps: [], events: [] };
      return null;
    }
    foot.buffer = { steps: [], events: [] };
    const session = {
      client_session_id: foot.session.id,
      device_type: 'insole',
      measurement_context: 'daily_walk',
      dashboard_version: foot.session.version,
      started_at: foot.session.startedAt,
      devices: [foot.device],
    };
    if (final) session.ended_at = iso(now());
    foot.session.queued = true;
    return {
      participant: participant.pseudonym,
      createdAt: now(),
      body: { batch_id: uuid(), trigger_type: trigger, session, steps, events },
    };
  }

  // 같은 발의 묶음 만들기는 한 번에 하나씩 (세션이 두 번 만들어지지 않게)
  function flushSide(side, trigger = 'auto', final = false) {
    const foot = feet[side];
    const job = (foot.lock ?? Promise.resolve()).then(async () => {
      const entry = await makeBatch(side, trigger, final);
      if (entry) await queue.add(entry);
      if (final) {
        foot.session = null;
        foot.buffer = { steps: [], events: [] };
      }
      return Boolean(entry);
    });
    foot.lock = job.catch(() => {});
    return job;
  }
  const closeSide = async (side) => {
    await flushSide(side, 'auto', true);
    await drain();
    stopTimerIfIdle();
  };

  // 큐의 앞에서부터 차례로 보냅니다. 일시 실패(네트워크·시간 초과·5xx·401)면 멈추고 다음 주기에 다시 합니다.
  async function drain() {
    if (draining || isTestMode()) return; // 시험 모드에서는 이미 쌓인 묶음도 그대로 두고 보내지 않음
    draining = true;
    try {
      for (const entry of await queue.all()) {
        const participant = getParticipant();
        if (!participant || participant.pseudonym !== entry.participant) break;
        try {
          const result = await send(entry.body);
          await queue.remove(entry.id);
          stats.sent++;
          if (result?.duplicate) stats.duplicates++;
          stats.lastUploadAt = now();
          stats.lastError = null;
        } catch (error) {
          const status = error?.status ?? 0;
          if (PERMANENT.has(status)) {
            await queue.remove(entry.id);
            stats.rejected++;
            stats.lastError = error.code ?? String(status);
            continue;
          }
          stats.lastError = error?.code ?? 'network_error';
          break;
        }
      }
    } finally {
      draining = false;
      await refreshPending();
    }
  }

  // 대기열의 묶음을 모두 지웁니다 (서버에서 기록을 지운 뒤 폰에 남은 묶음이 다시 올라오지 않게). 지운 개수를 돌려줍니다.
  async function clearQueue() {
    const entries = await queue.all();
    for (const entry of entries) await queue.remove(entry.id);
    await refreshPending();
    return entries.length;
  }

  async function tick() {
    for (const side of ['left', 'right']) await flushSide(side);
    await drain();
    stopTimerIfIdle();
  }

  const offConnection = ble.subscribe(onConnection);
  const offSamples = ble.onSamples(onSamples);
  refreshPending().then(() => {
    if (pending > 0) startTimer(); // 앱을 다시 열었을 때 남은 배치가 있으면 다시 보냄
  });
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('online', () => drain().catch(() => {}));
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    tick,
    drain,
    clearQueue,
    flushNow: () => tick(), // 수동 동기화용
    stop() {
      offConnection();
      offSamples();
      clearInterval(timer);
      timer = null;
    },
  };
}
