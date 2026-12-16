import { isSaturated, lastStance } from './pressure.js';

// 실제 인솔 값으로 화면 데이터(api/types.js 의 형식)를 만듭니다. 화면은 api/ 함수만 부릅니다.
const FRESH_MS = 1000; // 이 안에 패킷이 들어온 발만 "받는 중"으로 봅니다.
const connected = (foot) => foot.status === 'connected';

export function liveConnection(snap) {
  const l = connected(snap.left);
  const r = connected(snap.right);
  if (l && r) return 'both';
  if (l) return 'right-off';
  if (r) return 'left-off';
  return 'both-off';
}

// 지금 발이 땅에 닿아 있는가 (최근 샘플 기준, 압력 ADC > 300)
export function liveFootContact(recent) {
  const last = recent[recent.length - 1];
  return Boolean(last?.p && last.p.some((v) => v > 300));
}

export function liveInsolePairing(snap) {
  return {
    insoles: ['left', 'right'].map((side) => ({
      side,
      deviceName:
        snap[side].deviceName ?? (side === 'left' ? 'INSOLE-L' : 'INSOLE-R'),
      status: connected(snap[side]) ? 'connected' : 'searching',
    })),
  };
}

const tone = (percent) =>
  percent <= 10 ? 'critical' : percent <= 20 ? 'warning' : 'good';
const clock = (ms) =>
  new Date(ms).toLocaleTimeString('ko-KR', {
    hour12: false,
    timeZone: 'Asia/Seoul',
  });

function footCard(foot, now) {
  if (!connected(foot)) {
    return {
      batteryPercent: null,
      batteryTone: 'good',
      status: 'disconnected',
      received: '수신 —',
    };
  }
  const fresh =
    foot.lastPacketAt != null && now - foot.lastPacketAt <= FRESH_MS;
  const percent = foot.info?.batteryPercent ?? null;
  const hz = foot.info?.sampleRateHz;
  return {
    batteryPercent: percent,
    batteryTone: percent == null ? 'good' : tone(percent),
    status: fresh ? 'recording' : 'waiting',
    received: fresh && hz ? `수신 ${hz}Hz` : '수신 —',
  };
}

// 센서 상태: 앞발 안쪽(M1)·앞발 바깥쪽(M5)·뒤꿈치(H) 순서.
// 단선 의심(sensorHealth.js)이면 'broken', 최근 10초에 포화(adc ≥ 4090)가 있으면 'saturated'.
function sensorStates(recent, broken = [false, false, false]) {
  return [1, 2, 0].map((channel) =>
    broken[channel]
      ? 'broken'
      : isSaturated(recent, channel)
        ? 'saturated'
        : 'normal',
  );
}

// 시연 데이터의 default 와 같은 모양. 한쪽도 연결되지 않았으면 null(가짜 데이터를 씁니다).
export function liveOverview(
  snap,
  recentBySide,
  now = Date.now(),
  brokenBySide = {},
) {
  const indicator = liveConnection(snap);
  if (indicator === 'both-off') return null;
  const details = {
    left: sensorStates(recentBySide.left, brokenBySide.left),
    right: sensorStates(recentBySide.right, brokenBySide.right),
  };
  const ok = [...details.left, ...details.right].every((s) => s === 'normal');
  const last = Math.max(
    snap.left.lastPacketAt ?? 0,
    snap.right.lastPacketAt ?? 0,
  );
  return {
    kind: 'dashboard',
    title:
      indicator === 'both'
        ? '양쪽 인솔이 잘 연결돼 있어요.'
        : '연결 상태를 확인해주세요.',
    indicator,
    left: footCard(snap.left, now),
    right: footCard(snap.right, now),
    sensorSummary: ok ? '정상' : '확인 필요',
    sensorDetails: details,
    lastReceivedAt: last ? clock(last) : '—',
  };
}

// 직전 걸음 한 주기. 왼발을 먼저, 없으면 오른발. 아직 한 걸음도 없으면 null(시연 데이터).
export function livePressureDemo(recentBySide, gmax) {
  return (
    lastStance(recentBySide.left, gmax) ?? lastStance(recentBySide.right, gmax)
  );
}
