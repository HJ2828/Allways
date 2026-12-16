function footOverview(foot, nowMs) {
  const connected = foot.status === 'connected';
  const fresh = connected && foot.lastPacketAt && nowMs - Date.parse(foot.lastPacketAt) < 3000;
  return {
    batteryPercent: connected ? foot.batteryPercent : null,
    charging: connected && foot.charging === true,
    batteryTone: foot.batteryPercent < 20 ? 'critical' : foot.batteryPercent < 40 ? 'warning' : 'good',
    status: !connected ? 'disconnected' : fresh ? 'recording' : 'waiting',
    received: fresh ? `수신 ${foot.receiveRateHz}Hz` : '수신 —',
  };
}

export function getLiveDeviceOverview(snapshot, nowMs = Date.now()) {
  const left = footOverview(snapshot.left, nowMs);
  const right = footOverview(snapshot.right, nowMs);
  const connected = [snapshot.left, snapshot.right].some((foot) => foot.status === 'connected');
  const sensorDetails = {
    left: snapshot.left.status === 'connected' ? snapshot.left.sensorStatus : ['missing', 'missing', 'missing'],
    right: snapshot.right.status === 'connected' ? snapshot.right.sensorStatus : ['missing', 'missing', 'missing'],
  };
  const issue = Object.values(sensorDetails).flat().some((status) => status === 'broken' || status === 'saturated');
  const lastPacketAt = [snapshot.left.lastPacketAt, snapshot.right.lastPacketAt]
    .filter(Boolean).sort().at(-1);
  return {
    kind: connected ? 'dashboard' : 'disconnected',
    title: connected && left.status !== 'disconnected' && right.status !== 'disconnected'
      ? '양쪽 인솔이 잘 연결돼 있어요.' : '연결 상태를 확인해주세요.',
    left,
    right,
    sensorSummary: issue || (connected && (left.status === 'disconnected' || right.status === 'disconnected'))
      ? '확인 필요' : connected ? '정상' : '연결 없음',
    sensorDetails,
    lastReceivedAt: lastPacketAt ? new Date(lastPacketAt).toLocaleTimeString('ko-KR', { hour12: false }) : '—',
  };
}
