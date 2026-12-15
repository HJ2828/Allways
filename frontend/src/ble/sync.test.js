import test from 'node:test';
import assert from 'node:assert/strict';
import { createSyncManager } from './sync.js';
import { createMemoryQueue } from './syncQueue.js';
import { makeWave } from './wave.js';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const INFO = {
  batteryPercent: 80,
  firmwareCode: 0x32,
  packetFmt: 2,
  sampleRateHz: 100,
};
const foot = (status = 'idle', info = null) => ({
  status,
  info,
  deviceName: null,
  lostSamples: 0,
  packets: 0,
  lastPacketAt: null,
  error: null,
});

function setup({
  participant = { pseudonym: 'P01' },
  send,
  queue = createMemoryQueue(),
  version = '2026-12-14.1',
  t0 = 1700000000000 + 600,
  isTestMode,
} = {}) {
  let snap = { left: foot(), right: foot() };
  const listeners = new Set();
  const sampleListeners = new Set();
  const fakeBle = {
    getSnapshot: () => snap,
    subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    onSamples: (fn) => (
      sampleListeners.add(fn),
      () => sampleListeners.delete(fn)
    ),
  };
  const calls = [];
  let clock = t0;
  const env = { participant };
  const manager = createSyncManager({
    ble: fakeBle,
    queue,
    send: async (body) => {
      calls.push(body);
      return send ? send(body, calls.length) : { duplicate: false };
    },
    getParticipant: () => env.participant,
    getDashboardVersion: async () => version,
    isTestMode,
    storage: undefined,
    now: () => clock,
    intervalMs: 3600000,
  });
  const setStatus = (side, status, info) => {
    snap = {
      ...snap,
      [side]: { ...snap[side], status, info: info ?? snap[side].info },
    };
    for (const fn of listeners) fn();
  };
  const emit = (side, samples, lost = 0) => {
    for (const fn of sampleListeners) fn(side, samples, lost);
  };
  return {
    manager,
    calls,
    queue,
    env,
    setStatus,
    emit,
    advance: (ms) => (clock += ms),
    setClock: (ms) => (clock = ms),
  };
}
const walkOf = (n, side = 'left') =>
  makeWave({
    side,
    steps: Array.from({ length: n }, (_, i) => ({
      at: 2500 + i * 1200,
      stance: 700,
      first: 'heel',
    })),
  });

test('로그인 전·가짜 데이터 모드: 걸음 수만 세고 보내지도 큐에 넣지도 않음', async () => {
  const s = setup({ participant: null });
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(4));
  await s.manager.tick();
  assert.equal(s.calls.length, 0);
  assert.equal(await s.queue.count(), 0);
  assert.equal(s.manager.getSnapshot().steps.left.total, 3); // 마지막 걸음은 아직 확정 전
  s.manager.stop();
});

test('연결 → 걸음 판정 → 배치 전송: 서버 형식', async () => {
  const s = setup();
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(4));
  await s.manager.tick();
  assert.equal(s.calls.length, 1);
  const body = s.calls[0];
  assert.deepEqual(Object.keys(body).sort(), [
    'batch_id',
    'events',
    'session',
    'steps',
    'trigger_type',
  ]);
  assert.match(body.batch_id, UUID);
  assert.equal(body.trigger_type, 'auto');
  const session = body.session;
  assert.match(session.client_session_id, UUID);
  assert.equal(session.device_type, 'insole');
  assert.equal(session.measurement_context, 'daily_walk');
  assert.equal(session.dashboard_version, '2026-12-14.1');
  assert.equal(session.ended_at, undefined);
  assert.deepEqual(session.devices, [
    {
      side: 'L',
      firmware_version: 50,
      packet_format: '0x02',
      sample_rate_hz: 100,
      r_h_ohm: 2200,
      r_m1_ohm: 2200,
      r_m5_ohm: 2200,
    },
  ]);
  assert.equal(body.steps.length, 3);
  const [a] = body.steps;
  assert.equal(a.side, 'L');
  assert.equal(a.step_no, 1);
  assert.equal(a.contact_at, new Date(1700000002500).toISOString());
  assert.equal(a.stance_ms, 700);
  assert.equal(a.stride_ms, 1200);
  assert.equal(a.swing_ms, 500);
  assert.equal(a.is_valid, true);
  assert.equal(a.strike_type, 'heel');
  assert.ok(a.peak_h_us > 0 && a.contact_m1_sum_us > 0);
  assert.ok(new Date(session.started_at) < new Date(a.contact_at));
  assert.ok(
    !JSON.stringify(body).includes('"ts"'),
    '원시 샘플은 들어 있지 않음',
  );
  assert.equal(s.manager.getSnapshot().steps.left.total, 3);
  assert.equal(s.manager.getSnapshot().steps.left.valid, 3);
  assert.equal(s.manager.getSnapshot().sent, 1);
  assert.equal(s.manager.getSnapshot().pending, 0);
  assert.ok(s.manager.getSnapshot().lastUploadAt);
  s.manager.stop();
});

test('보내지 못하면 큐에 남고, 재전송은 같은 batch_id와 같은 내용', async () => {
  let fail = true;
  const s = setup({
    send: () => {
      if (fail)
        throw Object.assign(new Error('x'), {
          status: 503,
          code: 'request_failed',
        });
      return { duplicate: false };
    },
  });
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(4));
  await s.manager.tick();
  assert.equal(s.manager.getSnapshot().pending, 1);
  assert.equal(s.manager.getSnapshot().sent, 0);
  fail = false;
  await s.manager.drain();
  assert.equal(s.calls.length, 2);
  assert.deepEqual(s.calls[1], s.calls[0]);
  assert.equal(s.manager.getSnapshot().pending, 0);
  s.manager.stop();
});

test('같은 연결의 배치는 같은 세션, 끊으면 ended_at이 있는 마지막 배치, 다시 연결하면 새 세션', async () => {
  const s = setup();
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(3).slice(0, 450));
  await s.manager.tick();
  s.emit('left', walkOf(3).slice(450));
  s.advance(20000);
  s.setStatus('left', 'disconnected');
  await new Promise((r) => setTimeout(r, 10));
  const sessions = s.calls.map((c) => c.session.client_session_id);
  assert.ok(s.calls.length >= 2);
  assert.equal(new Set(sessions).size, 1);
  const last = s.calls.at(-1);
  assert.ok(last.session.ended_at);
  assert.ok(
    s.calls.slice(0, -1).every((c) => c.session.ended_at === undefined),
  );
  const ids = s.calls.map((c) => c.batch_id);
  assert.equal(new Set(ids).size, ids.length);
  const allSteps = s.calls.flatMap((c) => c.steps);
  assert.equal(new Set(allSteps.map((x) => x.step_no)).size, allSteps.length); // 걸음 번호 중복 없음
  for (const c of s.calls)
    for (const st of c.steps)
      assert.ok(new Date(st.contact_at) <= new Date(last.session.ended_at));
  const before = s.calls.length;
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(3));
  await s.manager.tick();
  assert.ok(s.calls.length > before);
  assert.notEqual(s.calls.at(-1).session.client_session_id, sessions[0]);
  s.manager.stop();
});

test('재연결: gap·reconnect 이벤트, 진행 중이던 걸음은 무효', async () => {
  const s = setup();
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(2).slice(0, 300));
  s.setStatus('left', 'reconnecting');
  s.advance(3000);
  s.setStatus('left', 'connected');
  await s.manager.tick();
  const body = s.calls[0];
  assert.deepEqual(
    body.events.map((e) => e.event_type),
    ['gap', 'reconnect'],
  );
  assert.equal(body.events[0].detail.gap_ms, 3000);
  assert.equal(body.events[1].detail, null);
  assert.equal(body.events[0].side, 'L');
  assert.match(body.events[0].client_event_id, UUID);
  assert.equal(body.steps.length, 1);
  assert.equal(body.steps[0].is_valid, false);
  s.manager.stop();
});

test('영구 실패(422)는 큐에서 빼고 다음 배치는 계속 보냄', async () => {
  const s = setup({
    send: (_, n) => {
      if (n === 1)
        throw Object.assign(new Error('x'), {
          status: 422,
          code: 'invalid_measurement',
        });
      return { duplicate: true };
    },
  });
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(3).slice(0, 450));
  await s.manager.tick();
  s.emit('left', walkOf(3).slice(450));
  await s.manager.tick();
  const snap = s.manager.getSnapshot();
  assert.equal(snap.rejected, 1);
  assert.equal(snap.duplicates, 1);
  assert.equal(snap.pending, 0);
  assert.equal(snap.lastError, null);
  s.manager.stop();
});

test('앱을 다시 열어도 큐가 남아 있어 이어서 보냄', async () => {
  const queue = createMemoryQueue();
  const first = setup({
    queue,
    send: () => {
      throw Object.assign(new Error('x'), { status: 0, code: 'network_error' });
    },
  });
  first.setStatus('left', 'connected', INFO);
  first.emit('left', walkOf(4));
  await first.manager.tick();
  assert.equal(await queue.count(), 1);
  first.manager.stop();
  const second = setup({ queue });
  await second.manager.drain();
  assert.equal(second.calls.length, 1);
  assert.equal(await queue.count(), 0);
  second.manager.stop();
});

test('다른 사람이 로그인하면 남의 배치를 보내지 않음', async () => {
  const queue = createMemoryQueue();
  const a = setup({
    queue,
    send: () => {
      throw Object.assign(new Error('x'), { status: 503 });
    },
  });
  a.setStatus('left', 'connected', INFO);
  a.emit('left', walkOf(4));
  await a.manager.tick();
  a.manager.stop();
  const b = setup({ queue, participant: { pseudonym: 'P02' } });
  await b.manager.drain();
  assert.equal(b.calls.length, 0);
  assert.equal(await queue.count(), 1);
  b.manager.stop();
});

test('서버 설정 버전을 아직 모르면(unknown) 첫 배치를 미룸', async () => {
  const s = setup({ version: 'unknown' });
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(4));
  await s.manager.tick();
  assert.equal(s.calls.length, 0);
  assert.equal(await s.queue.count(), 0);
  s.manager.stop();
});

test('시험 모드: sync 호출 0번, 대기열이 늘지 않음, 끄면 다시 정상 업로드', async () => {
  let testOn = true;
  const s = setup({ isTestMode: () => testOn });
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(4));
  await s.manager.tick();
  await s.manager.drain();
  assert.equal(s.calls.length, 0);
  assert.equal(await s.queue.count(), 0);
  assert.equal(s.manager.getSnapshot().steps.left.total, 3); // 화면 숫자는 그대로

  testOn = false; // 시험 모드를 꺼도 그동안의 걸음은 올라가지 않음
  await s.manager.tick();
  assert.equal(s.calls.length, 0);

  // 끈 뒤에 걸은 걸음은 정상 업로드
  s.emit(
    'left',
    makeWave({
      side: 'left',
      t0: 1700000000600 + 30000,
      steps: Array.from({ length: 4 }, (_, i) => ({
        at: 2500 + i * 1200,
        stance: 700,
        first: 'heel',
      })),
    }),
  );
  await s.manager.tick();
  assert.equal(s.calls.length, 1);
  assert.ok(s.calls[0].steps.length >= 1);
  s.manager.stop();
});

test('시험 모드를 켜기 전에 대기열에 있던 묶음은 지우지 않고 보내지도 않음', async () => {
  const s = setup();
  s.setStatus('left', 'connected', INFO);
  s.emit('left', walkOf(4));
  await s.queue.add({
    id: 'old',
    participant: 'P01',
    createdAt: 1,
    body: { batch_id: 'old' },
  });
  let testOn = true;
  const t = setup({ queue: s.queue, isTestMode: () => testOn });
  await t.manager.drain();
  assert.equal(t.calls.length, 0);
  assert.equal(await s.queue.count(), 1);
  testOn = false;
  await t.manager.drain();
  assert.equal(t.calls.length, 1); // 끄면 남아 있던 묶음이 올라감
  t.manager.stop();
  s.manager.stop();
});

test('업로드 대기열 비우기: 묶음 수를 돌려주고 모두 지움 (서버로 보내지 않음)', async () => {
  const s = setup();
  for (const id of ['a', 'b', 'c'])
    await s.queue.add({
      id,
      participant: 'P01',
      createdAt: 1,
      body: { batch_id: id },
    });
  assert.equal(await s.manager.clearQueue(), 3);
  assert.equal(await s.queue.count(), 0);
  assert.equal(s.manager.getSnapshot().pending, 0);
  assert.equal(s.calls.length, 0);
  s.manager.stop();
});
