"""오프라인 검증: 구간마다 (a) 앱 규칙 걸음 수 (b) 모델 걸음 수 (c) 직접 센 수를 비교합니다. (FR-AD-402, NFR-TS-006·007·021)

  (a) 앱 규칙   frontend/src/ble/steps.js 와 STEP_RULES 를 node 로 그대로 재생 (app_rule_replay.mjs). 날짜별 CSV 전체를 재생하고
                닿음 시각이 구간 [시작, 끝] 안인 유효 걸음을 셉니다.
  (b) 모델      동작 인식(과제 A, RF) + 닿음 검출(과제 B, TCN). 구간 앞뒤 3초를 문맥으로 넣고 닿음이 구간 안인 걸음을 셉니다.
                event_method: 발마다 모델의 유효 걸음이 앱 규칙(a)의 유효 걸음의 80% 미만이면 그 발은 앱 규칙을 씁니다
                (config.EVENT_DISAGREE_WARN = 0.20). v3.1 규칙(gait_metrics.rule_contacts)은 참고 열로만 같이 보여 줍니다.
                ours_run.py 는 비교 대상이 v3.1 규칙이라 여기와 다릅니다 (ours_run.py·ours.py 는 고치지 않았음).
  걸음 수는 왼발+오른발 합입니다 (앱·서버의 걸음 수와 같은 정의). 모델 쪽 유효 걸음은 gait_metrics.compute_steps 의 valid
  (지지 0.2~2.0초, 주기 0.6~2.5초, 끊김·결측 없음)이고, 앱 규칙의 유효 범위(0.2~3초, 0.6~4.5초)와 다릅니다.
  착지 유형: 모델 쪽 'midfoot'(두 부위가 20 ms 안에 함께)과 빈 값은 '불명확'으로 묶습니다.

보정(2점)은 보정 날짜 파일에서 구간을 지정해 구합니다 (한국 시각).
결과는 표준출력과 --out(JSON) 으로 냅니다. 원본 CSV·ours_results 는 저장소에 넣지 않습니다.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL', '2')
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(errors='replace', line_buffering=True)

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import daily_csv_adapter as AD
from gait import config as C
from gait import ours
from gait.gait_metrics import compute_steps, rule_contacts

PAD_S = 3.0   # 모델에 넣는 앞뒤 문맥


def kst_ms(day: str, hms: str) -> int:
    return int(datetime.strptime(f'{day} {hms}', '%Y-%m-%d %H:%M:%S').replace(tzinfo=AD.KST).timestamp() * 1000)


# ---------------------------------------------------------------- 보정
def calibrate(src: Path, day: str, zero: tuple, one: tuple) -> ours.Calibration:
    """zero/one = (시작 HH:MM:SS, 끝 HH:MM:SS) 한국 시각. 끝 초는 그 초 끝까지 포함."""
    df = AD.read_daily(src)
    a, b = kst_ms(day, min(zero[0], one[0])), kst_ms(day, max(zero[1], one[1])) + 999
    fr = AD.adapt(df, a, b, origin='common', source_name=src.name)
    with tempfile.TemporaryDirectory() as td:
        p = Path(td) / 'calib.csv'
        fr.to_csv(p, index=False)
        cdf, info = ours.read_frames(p)
    rel = lambda hms, end: (kst_ms(day, hms) - a + (1000 if end else 0)) / 1000.0     # noqa: E731
    cal = ours.fit_calibration(cdf, info, zero_s=(rel(zero[0], 0), rel(zero[1], 1)), one_s=(rel(one[0], 0), rel(one[1], 1)))
    cal.source = src.name
    return cal


# ---------------------------------------------------------------- 모델
class Models:
    def __init__(self):
        from gait.inference import ActivityModel, ContactModel, latest_artifact
        a, b = latest_artifact('A'), latest_artifact('B')
        if a is None or b is None:
            raise SystemExit('model_artifacts에 과제 A 또는 B 모델이 없습니다.')
        self.act, self.contact = ActivityModel(a), ContactModel(b)
        self.names = (f"A {a['model']} ({a['path'].name})", f"B {b['model']} ({b['path'].name})")


def run_models(models: Models, fr: pd.DataFrame, cal: ours.Calibration):
    from gait.inference import rotations
    with tempfile.TemporaryDirectory() as td:
        p = Path(td) / 'seg.csv'
        fr.to_csv(p, index=False)
        df, info = ours.read_frames(p)
    segs, pinfo = ours.to_segments(df, info, cal)
    rot = rotations(segs)
    for s in segs:
        s.activity = models.act.label(s, rot[s.side])
    ev = {'rule': {s.key: rule_contacts(s) for s in segs}, 'model': models.contact.contacts(segs, rot)}
    built = {m: {s.key: compute_steps(s, *ev[m][s.key], m) for s in segs} for m in ev}
    return segs, built


# ---------------------------------------------------------------- 구간 한 개
def seg_row(name: str, src: Path, day: str, t_from: str, t_to: str, real: int, app: list, cal, models, no_model: bool):
    a, b = kst_ms(day, t_from), kst_ms(day, t_to) + 999
    row = dict(name=name, window=f'{t_from}~{t_to}', real=real)
    # (a) 앱 규칙
    A = [x for x in app if a <= x['contactAt'] <= b and x['isValid']]
    All = [x for x in app if a <= x['contactAt'] <= b]
    st = lambda k: sum(1 for x in A if x['strikeType'] == k)   # noqa: E731
    row['app'] = dict(judged=len(All), valid=len(A), L=sum(x['side'] == 'L' for x in A), R=sum(x['side'] == 'R' for x in A),
                      heel=st('heel'), fore=st('forefoot'), unclear=st('unclear'))
    # M1 단선(0 근처) 비율: 구간 안 ADC 20 미만
    df = AD.read_daily(src)
    w = df[(df.ts_ms >= a) & (df.ts_ms <= b)]
    row['m1_zero_pct'] = {sd: round(float((pd.to_numeric(w[w.side == sd].m1_adc) < 20).mean() * 100), 1) if (w.side == sd).any() else None
                          for sd in ('left', 'right')}
    if no_model:
        return row
    # (b) 모델
    fr = AD.adapt(df, a - int(PAD_S * 1000), b + int(PAD_S * 1000), origin='foot', source_name=name)
    t0 = df[(df.ts_ms >= a - int(PAD_S * 1000)) & (df.ts_ms <= b + int(PAD_S * 1000))].groupby('side').ts_ms.min()
    t0 = {'L': int(t0.get('left', 0)), 'R': int(t0.get('right', 0))}
    t = time.perf_counter()
    segs, built = run_models(models, fr, cal)
    row['model_sec'] = round(time.perf_counter() - t, 1)
    per = {}
    for side in ('L', 'R'):
        keys = [s.key for s in segs if s.side == side]
        for m in ('model', 'rule'):
            parts = [built[m][k][0] for k in keys if len(built[m][k][0])]
            d = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=['t_on', 'valid', 'strike_type', 'activity_pred'])
            d['abs_on'] = d['t_on'] * 1000 + t0[side]
            d = d[(d['abs_on'] >= a) & (d['abs_on'] <= b)]
            per[(side, m)] = d
    out, V, sc = {}, {}, {}
    for side in ('L', 'R'):
        nm, nr, na = int(per[(side, 'model')]['valid'].sum()), int(per[(side, 'rule')]['valid'].sum()), row['app'][side]
        # event_method: 모델 유효 걸음이 앱 규칙(app_rule_replay) 유효 걸음의 80% 미만이면 그 발은 앱 규칙. v3.1 규칙 수는 참고용
        use = 'app' if (na > 0 and nm < (1 - C.EVENT_DISAGREE_WARN) * na) else 'model'
        out[side] = dict(model=nm, app=na, v31=nr, use=use)
        if use == 'model':
            d = per[(side, 'model')]
            d = d[d['valid']]
            h, f = int((d['strike_type'] == 'heel').sum()), int((d['strike_type'] == 'forefoot').sum())
            sc[side] = dict(n=len(d), heel=h, fore=f, unclear=len(d) - h - f, walk=[x == 'flat_walk' for x in d['activity_pred']])
        else:
            ap = [x for x in A if x['side'] == side]
            h, f = sum(x['strikeType'] == 'heel' for x in ap), sum(x['strikeType'] == 'forefoot' for x in ap)
            sc[side] = dict(n=len(ap), heel=h, fore=f, unclear=len(ap) - h - f, walk=[])
    walk = [w for d in sc.values() for w in d['walk']]
    row['model'] = dict(per_side=out, valid=sum(d['n'] for d in sc.values()),
                        model_valid=sum(o['model'] for o in out.values()), v31_valid=sum(o['v31'] for o in out.values()),
                        heel=sum(d['heel'] for d in sc.values()), fore=sum(d['fore'] for d in sc.values()),
                        unclear=sum(d['unclear'] for d in sc.values()),
                        walk_pct=round(float(np.mean(walk) * 100), 0) if walk else None)
    return row


# ---------------------------------------------------------------- 출력
def show(rows: list[dict], title: str, no_model: bool):
    print(f'\n## {title}')
    h = '| 시험 | 구간 | 직접 | 앱 규칙(유효) | 오차 | '
    h += '' if no_model else '모델(유효) | 오차 | 쓴 방식 L/R | 모델/v3.1(참고) | '
    h += '' if no_model else '오른발만 앱/모델/v3.1 | 왼발만 앱/모델/v3.1 | '
    h += '앱 착지 뒤/앞/불 | ' + ('' if no_model else '모델 착지 뒤/앞/불 | ') + 'M1 0근처(L/R %) |'
    print(h)
    print('|' + '---|' * (h.count('|') - 1))
    for r in rows:
        a = r['app']
        line = f"| {r['name']} | {r['window']} | {r['real']} | {a['valid']} (L{a['L']}/R{a['R']}, 판정 {a['judged']}) | {a['valid'] - r['real']:+d} | "
        if not no_model:
            m = r['model']
            ps = m['per_side']
            line += (f"{m['valid']} | {m['valid'] - r['real']:+d} | {ps['L']['use']}/{ps['R']['use']} | "
                     f"{m['model_valid']}/{m['v31_valid']} | ")
        if not no_model:
            ps = r['model']['per_side']
            line += (f"{a['R']}/{ps['R']['model']}/{ps['R']['v31']} | {a['L']}/{ps['L']['model']}/{ps['L']['v31']} | ")
        line += f"{a['heel']}/{a['fore']}/{a['unclear']} | "
        if not no_model:
            m = r['model']
            line += f"{m['heel']}/{m['fore']}/{m['unclear']} | "
        line += f"{r['m1_zero_pct']['left']}/{r['m1_zero_pct']['right']} |"
        print(line)


TESTS_1216 = [('평지 50걸음 1회', '10:20:29', '10:21:28', 50), ('평지 50걸음 2회', '10:22:00', '10:22:56', 50),
              ('뒤꿈치 먼저 10회', '10:23:32', '10:23:50', 10), ('앞꿈치 먼저 10회', '10:24:06', '10:24:28', 10)]
TESTS_1215 = [('평지 50걸음 1회', '17:04:08', '17:05:03', 50), ('평지 50걸음 2회', '17:06:15', '17:06:59', 50)]


def replay(src: Path) -> list:
    r = subprocess.run(['node', str(HERE / 'app_rule_replay.mjs'), str(src)], capture_output=True, text=True, encoding='utf-8')
    if r.returncode:
        raise SystemExit(f'앱 규칙 재생 실패: {r.stderr[:300]}')
    return json.loads(r.stdout)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--main', type=Path, required=True, help='공식 데이터 날짜별 CSV (12-16)')
    p.add_argument('--main-day', default='2026-12-16')
    p.add_argument('--ref', type=Path, help='참고 데이터 날짜별 CSV (12-15, 왼발 M1 단선)')
    p.add_argument('--ref-day', default='2026-12-15')
    p.add_argument('--zero', nargs=2, default=['10:18:01', '10:18:05'], metavar=('시작', '끝'))
    p.add_argument('--one', nargs=2, default=['10:18:30', '10:18:44'], metavar=('시작', '끝'))
    p.add_argument('--no-model', action='store_true', help='모델을 돌리지 않고 앱 규칙·보정만 (TensorFlow 없이 점검)')
    p.add_argument('--out', type=Path)
    a = p.parse_args(argv)

    t_all = time.perf_counter()
    cal = calibrate(a.main, a.main_day, tuple(a.zero), tuple(a.one))
    print(f'## 보정 ({cal.method})  파일 {cal.source}  발 듦 {a.zero[0]}~{a.zero[1]}, 두 발로 섬 {a.one[0]}~{a.one[1]}')
    for sd in ('L', 'R'):
        print(f'  {sd}  발 듦 {np.round(cal.zero[sd], 1).tolist()} µS   두 발로 섬 {np.round(cal.one[sd], 1).tolist()} µS   (①안쪽 M1 ②바깥쪽 M5 ③뒤꿈치 H)')
    for w in cal.warnings:
        print('  주의:', w)
    models = None if a.no_model else Models()
    if models:
        print('  모델:', ' / '.join(models.names))
    res = {}
    app = replay(a.main)
    rows = [seg_row(n, a.main, a.main_day, f, t, r, app, cal, models, a.no_model) for n, f, t, r in TESTS_1216]
    show(rows, '공식 데이터 (12-16)', a.no_model)
    res['main'] = rows
    if a.ref:
        app2 = replay(a.ref)
        rows2 = [seg_row(n, a.ref, a.ref_day, f, t, r, app2, cal, models, a.no_model) for n, f, t, r in TESTS_1215]
        show(rows2, '참고 데이터 (12-15, 왼발 M1 단선, 12-16 보정값 사용)', a.no_model)
        res['ref'] = rows2
    print(f'\n총 실행 {time.perf_counter() - t_all:.1f}초')
    if a.out:
        a.out.write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str), encoding='utf-8')


if __name__ == '__main__':
    main()
