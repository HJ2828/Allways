// 기기 상태 6바이트 해석 (설명서 "기기 상태와 진동 명령")
//   0 배터리 %  1 충전 중  2 펌웨어  3 좌우(0=L, 1=R)  4 현재 패킷 형식  5 측정 범위 코드
const RATE_HZ = {
  0x01: 50,
  0x02: 100,
  0x04: 200,
  // 라이트(클립): 압력 없이 IMU만 보냅니다.
  0x11: 50,
  0x12: 100,
  0x14: 200,
};

export function parseStatus(dv) {
  if (!dv || dv.byteLength < 6) return null;
  const battery = dv.getUint8(0);
  const fw = dv.getUint8(2);
  const fmt = dv.getUint8(4);
  return {
    batteryPercent: Math.min(100, battery),
    charging: dv.getUint8(1) === 1,
    firmwareCode: fw,
    firmware: `${fw >> 4}.${fw & 0x0f}`, // 0x32 → "3.2"
    side: dv.getUint8(3) === 0 ? 'left' : 'right',
    packetFmt: fmt,
    sampleRateHz: RATE_HZ[fmt] ?? null,
    rangeCode: dv.getUint8(5), // 0x01 = ±16g, ±2000°/s
  };
}
