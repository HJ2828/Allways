import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkToCsv, CSV_HEADER, csvFileName, makeChunk } from './csv.js';
import { createPacketDecoder } from './decoder.js';
import { createRecorder } from './recorder.js';
import { cutoffDate, seoulDate } from './dates.js';

const EXAMPLE = [
  0x02,
  0x02,
  0x01,
  0xe4,
  0x0c,
  0xf0,
  0x0a,
  0x28,
  0x0a,
  0xc5,
  0xfe,
  0xf3,
  0xff,
  0x22,
  0xf8,
  0x04,
  0x00,
  0xd4,
  0xff,
  0x04,
  0x00,
  ...new Array(18).fill(0),
];
const meta = {
  date: '2026-12-14',
  participant: 'P01',
  dashboardVersion: '2026-12-14.1',
  source: 'measured',
};
const exampleSamples = () =>
  createPacketDecoder('left')(new DataView(Uint8Array.from(EXAMPLE).buffer))
    .samples;

test('열 이름과 순서', () => {
  assert.equal(
    CSV_HEADER,
    'ts_ms,participant,side,seq,fmt,h_adc,m1_adc,m5_adc,ax_g,ay_g,az_g,gx_dps,gy_dps,gz_dps,r_h,r_m1,r_m5,source,dashboard_version',
  );
});

test('설명서 예시 샘플이 CSV 한 줄로 나옴 (ADC 원래 값 유지)', () => {
  const lines = chunkToCsv(makeChunk(exampleSamples(), meta))
    .trim()
    .split('\n');
  assert.equal(lines.length, 2);
  const cells = lines[0].split(',');
  assert.equal(cells.length, CSV_HEADER.split(',').length);
  assert.deepEqual(cells.slice(1), [
    'P01',
    'left',
    '258',
    '2',
    '3300',
    '2800',
    '2600',
    '-0.154',
    '-0.006',
    '-0.983',
    '0.28',
    '-3.08',
    '0.28',
    '2200',
    '2200',
    '2200',
    'measured',
    '2026-12-14.1',
  ]);
  assert.ok(Number.isInteger(Number(cells[0])));
});

test('클립 샘플은 압력·저항 칸이 비어 있음', () => {
  const imu = EXAMPLE.slice(9, 21);
  const dv = new DataView(
    Uint8Array.from([0x14, 0, 0, ...imu, ...imu, ...imu, ...imu]).buffer,
  );
  const samples = createPacketDecoder('right')(dv).samples;
  const cells = chunkToCsv(makeChunk(samples, meta)).split('\n')[0].split(',');
  assert.deepEqual(cells.slice(5, 8), ['', '', '']);
  assert.deepEqual(cells.slice(14, 17), ['', '', '']);
});

test('파일 이름과 서울 날짜', () => {
  assert.equal(csvFileName('P01', '2026-12-14'), 'P01_20261214_raw.csv');
  assert.equal(csvFileName('LOCAL', '2026-01-02'), 'LOCAL_20260102_raw.csv');
  assert.equal(seoulDate(Date.parse('2026-12-14T14:59:59Z')), '2026-12-14');
  assert.equal(seoulDate(Date.parse('2026-12-14T15:00:00Z')), '2026-12-15'); // 서울 자정
});

test('보관 기간: 오늘 포함 7일을 남기고 그 전 날짜를 지움', () => {
  const now = Date.parse('2026-12-14T03:00:00Z');
  assert.equal(cutoffDate(now), '2026-12-08'); // 08~14일 보관, 07일 이전 삭제
});

test('기록기: 100개마다 저장하고 서울 자정에서 날짜별로 나눔', async () => {
  const saved = [];
  const recorder = createRecorder({
    store: { putChunk: async (c) => saved.push(c) },
    getMeta: () => ({
      participant: 'LOCAL',
      dashboardVersion: 'v',
      source: 'measured',
    }),
    maxSamples: 1000,
  });
  const base = Date.parse('2026-12-14T14:59:59.990Z');
  const sample = (i) => ({
    side: 'left',
    tsMs: base + i * 10,
    seq: i,
    fmt: 2,
    p: [1, 2, 3],
    acc: [0, 0, 0],
    gyr: [0, 0, 0],
  });
  recorder.add('left', [0, 1, 2, 3].map(sample));
  await recorder.stop();
  assert.deepEqual(
    saved.map((c) => [c.date, c.ts.length]),
    [
      ['2026-12-14', 1],
      ['2026-12-15', 3],
    ],
  );
  assert.equal(saved[0].participant, 'LOCAL');
});

test('저장 용량 추정: 한 시간(양발 100Hz)', () => {
  const n = 100 * 3600; // 발 하나, 한 시간
  const chunk = makeChunk(
    Array.from({ length: 100 }, (_, i) => ({
      side: 'left',
      tsMs: 1.7e12 + i,
      seq: i,
      fmt: 2,
      p: [3300, 2800, 2600],
      acc: [-0.154, -0.006, -0.983],
      gyr: [0.28, -3.08, 0.28],
    })),
    meta,
  );
  const bytes = (c) =>
    c.ts.byteLength +
    c.seq.byteLength +
    c.fmt.byteLength +
    c.adc.byteLength +
    c.imu.byteLength;
  const csvLine = chunkToCsv(chunk).split('\n')[0].length + 1;
  console.log(
    `  IndexedDB ${(((bytes(chunk) / 100) * n * 2) / 1e6).toFixed(1)}MB/시간, CSV ${((csvLine * n * 2) / 1e6).toFixed(1)}MB/시간 (양발)`,
  );
  assert.ok(bytes(chunk) / 100 === 29);
});

test("예전에 'real'로 저장된 묶음도 'measured'로 내보냄", () => {
  const chunk = { ...makeChunk(exampleSamples(), meta), source: 'real' };
  assert.ok(chunkToCsv(chunk).split('\n')[0].includes(',measured,'));
});
