// 시험·화면 점검용 가짜 보행 파형 (설명서 기준 100Hz, 압력 3채널 ADC). 서버에는 보내지 않습니다.
// steps: [{ at(ms, 첫 닿음), stance(ms), first: 'heel' | 'fore' | 'both' | 'late-heel' }]
export function makeWave({
  steps,
  hz = 100,
  side = 'left',
  t0 = 1700000000000,
  tail = 600,
  lostAt = [],
}) {
  const dt = 1000 / hz;
  const end = Math.max(...steps.map((s) => s.at + s.stance)) + tail;
  const samples = [];
  let seq = 0;
  for (let ms = 0; ms <= end; ms += dt) {
    let p = [0, 0, 0];
    for (const s of steps) {
      const x = ms - s.at;
      if (x < 0 || x >= s.stance) continue;
      const f = x / s.stance;
      const heelStart = s.first === 'fore' ? 0.2 : 0;
      const foreStart =
        s.first === 'heel'
          ? 0.2
          : s.first === 'fore'
            ? 0
            : s.first === 'both'
              ? 0
              : 0.1;
      const heel =
        f < heelStart ? 0 : f < 0.3 + heelStart ? 3500 : f < 0.7 ? 2000 : 0;
      const fore = f < foreStart ? 0 : 3300;
      p = [heel, fore, fore];
    }
    samples.push({
      side,
      tsMs: t0 + ms,
      seq: seq++ & 0xffff,
      fmt: 2,
      p,
      acc: [0, 0, 0],
      gyr: [0, 0, 0],
    });
  }
  return samples.filter((_, i) => !lostAt.includes(i));
}
