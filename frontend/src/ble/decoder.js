import { R_OHM } from './config.js';

// 설명서 "디코더와 시간 복원"의 makeDecoder·toG를 그대로 옮겼습니다. (고치지 않습니다.)
const PERIOD_MS = {
  0x14: 5,
  0x12: 10,
  0x11: 20, // 클립
  0x04: 5,
  0x02: 10,
  0x01: 20,
}; // 인솔

export function makeDecoder(side) {
  let t0 = null,
    prevSeq = null,
    n = 0,
    lastFmt = null;
  return function decode(dv) {
    const fmt = dv.getUint8(0),
      seq = dv.getUint16(1, true);
    const period = PERIOD_MS[fmt];
    const insole = fmt < 0x10;
    const pB = insole ? (fmt === 0x01 ? 1 : 2) : 0; // 압력 1개 바이트 수
    const S = 3 * pB + 12; // 샘플 1개 크기
    const N = (dv.byteLength - 3) / S;
    if (!period || !Number.isInteger(N)) return { samples: [], lost: 0 };

    let lost = 0;
    if (t0 === null || fmt !== lastFmt) {
      t0 = performance.now();
      n = 0;
      lastFmt = fmt;
    } else {
      const d = (seq - prevSeq + 65536) % 65536;
      lost = Math.max(0, d - 1) * N;
      n += d;
    }
    prevSeq = seq;

    const samples = [];
    for (let k = 0; k < N; k++) {
      const o = 3 + S * k,
        q = o + 3 * pB;
      const p = insole
        ? [0, 1, 2].map((i) =>
            pB === 2 ? dv.getUint16(o + 2 * i, true) : dv.getUint8(o + i) * 16,
          )
        : null; // [H, M1, M5] ADC
      samples.push({
        side,
        t: t0 + (n * N + k) * period,
        p,
        acc: [0, 2, 4].map((i) => dv.getInt16(q + i, true) * 0.000488),
        gyr: [6, 8, 10].map((i) => dv.getInt16(q + i, true) * 0.07),
      });
    }
    return { samples, lost };
  };
}

// 압력 ADC → 전도도(µS), 힘에 거의 비례
export function toG(adc, r) {
  if (adc < 50) return 0;
  return (1e6 * Math.min(adc, 4094)) / (r * (4095 - Math.min(adc, 4094)));
}

// 채널별 전도도. 저항은 R_OHM 설정에서 읽습니다. 압력이 없는 클립 샘플이면 null.
export function toGroup(p, r = R_OHM) {
  if (!p) return null;
  return { H: toG(p[0], r.H), M1: toG(p[1], r.M1), M5: toG(p[2], r.M5) };
}

// 위 디코더를 한 번 감싸서 CSV·화면이 쓰는 형태로 돌려줍니다.
//   tsMs = performance.timeOrigin + 샘플 시각(t)  → UTC 밀리초
//   seq·fmt는 패킷 첫 3바이트에서 다시 읽습니다. (makeDecoder 안은 건드리지 않습니다.)
export function createPacketDecoder(side) {
  const decode = makeDecoder(side);
  return function decodePacket(dv) {
    const { samples, lost } = decode(dv);
    if (!samples.length) return { samples, lost };
    const fmt = dv.getUint8(0);
    const seq = dv.getUint16(1, true);
    return {
      lost,
      samples: samples.map((s) => ({
        side: s.side,
        tsMs: performance.timeOrigin + s.t,
        seq,
        fmt,
        p: s.p,
        acc: s.acc,
        gyr: s.gyr,
      })),
    };
  };
}
