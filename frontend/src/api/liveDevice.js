function footOverview(foot, nowMs) {
  const connected = foot.status === 'connected';
  const lastPacketAt = typeof foot.lastPacketAt === 'number'
    ? foot.lastPacketAt
    : Date.parse(foot.lastPacketAt ?? '');
  const fresh = connected && Number.isFinite(lastPacketAt) && nowMs - lastPacketAt < 3000;
  const batteryPercent = foot.batteryPercent ?? foot.info?.batteryPercent ?? null;
  return {
    batteryPercent: connected ? batteryPercent : null,
    charging: connected && (foot.charging ?? foot.info?.charging) === true,
    batteryTone: batteryPercent < 20 ? 'critical' : batteryPercent < 40 ? 'warning' : 'good',
    status: !connected ? 'disconnected' : fresh ? 'recording' : 'waiting',
    received: fresh ? `수신 ${foot.sampleRateHz ?? foot.info?.sampleRateHz ?? '?'}Hz` : '수신 —',
  };
}

const isLightFoot = (foot) =>
  foot.deviceName?.startsWith('CLIP-') || (foot.info?.packetFmt ?? 0) >= 0x10;

export function getLiveDeviceOverview(snapshot, nowMs = Date.now()) {
  const left = footOverview(snapshot.left, nowMs);
  const right = footOverview(snapshot.right, nowMs);
  const leftConnected = snapshot.left.status === 'connected';
  const rightConnected = snapshot.right.status === 'connected';
  const connected = leftConnected || rightConnected;
  const light = [snapshot.left, snapshot.right].some(
    (foot) => foot.status === 'connected' && isLightFoot(foot),
  );
  const sensorDetails = {
    left: leftConnected ? snapshot.left.sensorStatus : ['missing', 'missing', 'missing'],
    right: rightConnected ? snapshot.right.sensorStatus : ['missing', 'missing', 'missing'],
  };
  const issue = Object.values(sensorDetails).flat().some((status) => status === 'broken' || status === 'saturated');
  const lastPacketAt = [snapshot.left.lastPacketAt, snapshot.right.lastPacketAt]
    .filter(Boolean).sort().at(-1);
  return {
    kind: connected ? 'dashboard' : 'disconnected',
    title: leftConnected && rightConnected
      ? '양쪽 인솔이 잘 연결돼 있어요.' : '연결 상태를 확인해주세요.',
    left,
    right,
    sensorStatusAvailable: !light,
    sensorSummary: light
      ? '확인 불가'
      : issue || (connected && (!leftConnected || !rightConnected))
      ? '확인 필요' : connected ? '정상' : '연결 없음',
    sensorDetails,
    lastReceivedAt: lastPacketAt ? new Date(lastPacketAt).toLocaleTimeString('ko-KR', { hour12: false }) : '—',
  };
}
