// 날짜별 CSV를 앱의 걸음 판정(frontend/src/ble/steps.js + STEP_RULES)으로 그대로 재생합니다.
// 사용: node app_rule_replay.mjs <날짜별 CSV> [출력.json]   (출력을 생략하면 표준출력)
// 앱과 같은 방식: 발마다 따로, 1초 넘는 끊김에서 구간을 나눔, 패킷(2샘플)마다 push, 빠진 샘플 수를 lost로 전달.
// 출력: 걸음 목록 [{side, contactAt, liftAt, stanceMs, swingMs, strideMs, strikeType, isValid}] (UTC ms)
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ble = (f) => pathToFileURL(resolve(here, '../../frontend/src/ble/', f)).href;
const { createStepDetector } = await import(ble('steps.js'));
const { STEP_RULES } = await import(ble('config.js'));

const [, , csvPath, outPath] = process.argv;
if (!csvPath) { console.error('사용: node app_rule_replay.mjs <CSV> [out.json]'); process.exit(2); }
const lines = readFileSync(csvPath, 'utf-8').replace(/^\uFEFF/, '').split(/\r?\n/);
const head = lines.shift().split(',');
const ix = Object.fromEntries(head.map((h, i) => [h, i]));
for (const k of ['ts_ms', 'side', 'h_adc', 'm1_adc', 'm5_adc', 'gx_dps', 'gy_dps', 'gz_dps'])
  if (!(k in ix)) { console.error(`열이 없습니다: ${k}`); process.exit(2); }

const rows = { left: [], right: [] };
for (const l of lines) {
  if (!l) continue;
  const c = l.split(',');
  if (!rows[c[ix.side]]) continue;
  rows[c[ix.side]].push({
    side: c[ix.side], tsMs: +c[ix.ts_ms], seq: +c[ix.seq], fmt: +c[ix.fmt],
    p: [+c[ix.h_adc], +c[ix.m1_adc], +c[ix.m5_adc]], acc: [0, 0, 0],
    gyr: [+c[ix.gx_dps], +c[ix.gy_dps], +c[ix.gz_dps]],
  });
}
const out = [];
for (const side of ['left', 'right']) {
  const s = rows[side];
  const segs = []; let a = 0;
  for (let i = 1; i <= s.length; i++) if (i === s.length || s[i].tsMs - s[i - 1].tsMs > 1000) { segs.push([a, i - 1]); a = i; }
  for (const [x, y] of segs) {
    const det = createStepDetector(side, { rules: STEP_RULES });
    const seg = s.slice(x, y + 1);
    const push = (r) => out.push(...r.map((st) => ({
      side: st.side, contactAt: st.contactAt, liftAt: st.liftAt, stanceMs: st.stanceMs, swingMs: st.swingMs,
      strideMs: st.strideMs, strikeType: st.strikeType, isValid: st.isValid })));
    for (let i = 0; i < seg.length; i += 2) {
      const grp = seg.slice(i, i + 2); let lost = 0;
      if (i) { const dt = grp[0].tsMs - seg[i - 1].tsMs; if (dt > 15) lost = Math.round(dt / 10) - 1; }
      push(det.push(grp, lost));
    }
    push(det.interrupt());
  }
}
out.sort((p, q) => p.contactAt - q.contactAt);
const json = JSON.stringify(out);
if (outPath) writeFileSync(outPath, json); else console.log(json);
console.error(`걸음 ${out.length}개 (유효 ${out.filter((v) => v.isValid).length})`);
