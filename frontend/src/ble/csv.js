import { R_OHM } from './config.js';

// 원시 CSV (FR-AD-306, NFR-DV-005). ADC 원래 값을 그대로 남깁니다.
export const CSV_HEADER = [
  'ts_ms',
  'participant',
  'side',
  'seq',
  'fmt',
  'h_adc',
  'm1_adc',
  'm5_adc',
  'ax_g',
  'ay_g',
  'az_g',
  'gx_dps',
  'gy_dps',
  'gz_dps',
  'r_h',
  'r_m1',
  'r_m5',
  'source',
  'dashboard_version',
].join(',');

// 한 묶음(chunk)은 같은 발·같은 날짜의 샘플을 배열 여러 개로 압축해 둔 것입니다.
//   { date, side, participant, dashboardVersion, source, r:[H,M1,M5],
//     ts:Float64Array, seq:Uint16Array, fmt:Uint8Array, adc:Uint16Array(3n), imu:Int16Array(6n) }
// 가속도·자이로는 센서가 보낸 정수를 저장하고, 내보낼 때 설명서의 배율(0.000488, 0.07)을 곱합니다.
export const ACC_SCALE = 0.000488;
export const GYR_SCALE = 0.07;

export function makeChunk(samples, meta) {
  const n = samples.length;
  const chunk = {
    date: meta.date,
    side: samples[0].side,
    participant: meta.participant,
    dashboardVersion: meta.dashboardVersion,
    source: meta.source,
    r: [R_OHM.H, R_OHM.M1, R_OHM.M5],
    ts: new Float64Array(n),
    seq: new Uint16Array(n),
    fmt: new Uint8Array(n),
    adc: new Uint16Array(3 * n),
    imu: new Int16Array(6 * n),
  };
  samples.forEach((s, i) => {
    chunk.ts[i] = s.tsMs;
    chunk.seq[i] = s.seq;
    chunk.fmt[i] = s.fmt;
    if (s.p) chunk.adc.set(s.p, 3 * i);
    for (let k = 0; k < 3; k++) {
      chunk.imu[6 * i + k] = Math.round(s.acc[k] / ACC_SCALE);
      chunk.imu[6 * i + 3 + k] = Math.round(s.gyr[k] / GYR_SCALE);
    }
  });
  return chunk;
}

const csvText = (value) =>
  /[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

// 클립(fmt 0x1X)에는 압력이 없어서 압력·저항 칸을 비웁니다.
export function chunkToCsv(chunk) {
  const lines = [];
  const head = `,${csvText(chunk.participant)},${chunk.side},`;
  // 예전 버전이 저장한 'real'은 서버·요구사항과 같은 'measured'로 바꿔 내보냅니다. (NFR-AN-001)
  const source = chunk.source === 'real' ? 'measured' : chunk.source;
  const tail = `,${source},${csvText(chunk.dashboardVersion)}`;
  for (let i = 0; i < chunk.ts.length; i++) {
    const insole = chunk.fmt[i] < 0x10;
    const adc = insole
      ? `${chunk.adc[3 * i]},${chunk.adc[3 * i + 1]},${chunk.adc[3 * i + 2]}`
      : ',,';
    const imu = chunk.imu;
    const g = (k) => (imu[6 * i + k] * ACC_SCALE).toFixed(3);
    const d = (k) => (imu[6 * i + k] * GYR_SCALE).toFixed(2);
    const r = insole ? chunk.r.join(',') : ',,';
    lines.push(
      `${Math.round(chunk.ts[i])}${head}${chunk.seq[i]},${chunk.fmt[i]},${adc},` +
        `${g(0)},${g(1)},${g(2)},${d(3)},${d(4)},${d(5)},${r}${tail}`,
    );
  }
  return lines.join('\n') + '\n';
}

export const csvFileName = (participant, date) =>
  `${participant}_${date.replaceAll('-', '')}_raw.csv`;
