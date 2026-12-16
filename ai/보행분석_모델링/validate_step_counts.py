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


def norm_hms(text: str) -> str:
    """HH:MM 또는 HH:MM:SS 를 HH:MM:SS 로 맞춥니다. 형식이 틀리면 SystemExit."""
    parts = text.strip().split(':')
    if len(parts) not in (2, 3) or not all(p.isdigit() for p in parts):
        raise SystemExit(f'시각 형식이 틀렸습니다: {text!r} (HH:MM 또는 HH:MM:SS)')
    h, m, sec = int(parts[0]), int(parts[1]), int(parts[2]) if len(parts) == 3 else 0
    if not (0 <= h < 24 and 0 <= m < 60 and 0 <= sec < 60):
        raise SystemExit(f'시각 범위가 틀렸습니다: {text!r}')
    return f'{h:02d}:{m:02d}:{sec:02d}'


def time_window(day: str, start: str | None = None, end: str | None = None) -> tuple[int, int, str | None]:
    """분석 구간 (a, b, 표기). 한국 날짜 day 안에서 start~end(끝 초 포함). 둘 다 없으면 하루 전체이고 표기는 None."""
    if start is None and end is None:
        a = kst_ms(day, '00:00:00')
        return a, a + 86400000 - 1, None
    s, e = norm_hms(start or '00:00:00'), norm_hms(end or '23:59:59')
    if s > e:
        raise SystemExit(f'--start({s})가 --end({e})보다 늦습니다.')
    return kst_ms(day, s), kst_ms(day, e) + 999, f'{s}~{e}'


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


# ---------------------------------------------------------------- 하루 전체 분석 (upload_daily_analysis.py가 씀)
METRIC_NAMES = ('stance_ms', 'swing_ms', 'stride_ms', 'cadence_spm', 'heel_strike')


def aggregate_metrics(rows: list[dict]) -> list[dict]:
    """걸음별 값 → 지표·발(L/R/B)별 n·합·제곱합. 원시 걸음 값은 여기서 끝나고 밖으로 나가지 않습니다."""
    out = []
    for name in METRIC_NAMES:
        for side in ('L', 'R', 'B'):
            v = [r[name] for r in rows if r.get(name) is not None and (side == 'B' or r['side'] == side)]
            if v:
                out.append(dict(metric=name, side=side, n=len(v), sum_value=round(float(np.sum(v)), 6),
                                sumsq_value=round(float(np.sum(np.square(v))), 6)))
    return out


# ---------------------------------------------------------------- 서버로 보내는 경고(사용자용)와 로컬 메모(기술용)
BROKEN_ADC = 20          # 이 값 미만이면 신호가 끊긴 것으로 봄 (판정 기준은 이전과 같음)
BROKEN_RATIO = 0.20      # 기록 시간의 이 비율을 넘으면 경고
CHECKED_CHANNELS = ('m1_adc',)   # 지금 판정하는 채널은 앞쪽 안쪽(M1)뿐. 뒤꿈치·앞쪽 바깥쪽은 발을 들면 0에 가까워져 같은 기준을 쓸 수 없음
CHANNEL_PLACE = {'m1_adc': '앞쪽 안쪽', 'm5_adc': '앞쪽 바깥쪽', 'h_adc': '뒤꿈치'}
FOOT_KO = {'L': '왼발', 'R': '오른발'}


def user_warning(side: str, channel: str) -> str:
    """화면에 그대로 보이는 한 문장 (-요체, 숫자·센서 기호·퍼센트 없음)."""
    return f'{FOOT_KO[side]} {CHANNEL_PLACE[channel]} 센서 신호가 자주 끊겨서, 발 디딤 방식은 참고로만 봐 주세요.'


def compose_messages(sides: dict, broken: dict, cal_warnings: list) -> tuple[list, list]:
    """(서버로 보낼 warnings, 로컬 메모 notes).
    warnings: 사용자에게 보여 줄 문장만. 모델→앱 규칙 전환은 화면이 직접 안내하므로 넣지 않습니다.
    notes   : 퍼센트·걸음 수·비교값 같은 기술 문장. 실행 결과와 --report에만 남고 서버로 가지 않습니다."""
    warnings, notes = [], []
    for side in ('L', 'R'):
        for channel, share in broken.get(side, {}).items():
            if share > BROKEN_RATIO:
                warnings.append(user_warning(side, channel))
                notes.append(f'{FOOT_KO[side]} {channel}: ADC {BROKEN_ADC} 미만인 시간이 기록의 {share * 100:.0f}%입니다 (기준 {BROKEN_RATIO * 100:.0f}% 초과).')
        info = sides[side]
        if info['use'] == 'rule':
            notes.append(f"{FOOT_KO[side]}: 모델 걸음 {info['model']}개가 앱 규칙 {info['app']}개의 80% 미만이라 앱 규칙으로 지표를 만들었습니다.")
    notes += list(cal_warnings)
    return warnings, notes


def analyze_day(src: Path, day: str, cal: ours.Calibration, models: Models,
                start: str | None = None, end: str | None = None) -> dict:
    """하루 CSV 전체(한국 날짜 day)를 분석해 업로드할 요약을 돌려줍니다.
    model_steps_*  = 모델(닿음 검출)의 유효 걸음 수 (방식과 무관한 모델 자체의 값)
    event_method_* = 발마다 모델 유효 걸음이 앱 규칙(app_rule_replay) 유효 걸음의 80% 미만이면 'rule'(앱 규칙), 아니면 'model'
    metrics        = 위에서 고른 방식의 유효 걸음으로 만든 지표 (stance·swing·stride 는 ms, cadence 는 걸음/분, heel_strike 는 0/1)
    walking_share  = 기록된 시간 중 모델이 평지 걷기로 본 시간의 비율 (두 발 합산)
    warnings = 서버로 보내는 사용자용 문장, notes = 로컬에만 남기는 기술 문장 (compose_messages).
    걸음 수·지표는 닿음이 분석 구간 안에 있는 유효 걸음만 셉니다.
    start·end(한국 시각 HH:MM[:SS])를 주면 구간 밖 행은 모델·규칙 재생·지표·경고 계산에서 모두 뺍니다. 없으면 그날 하루 전체."""
    a, b, window = time_window(day, start, end)
    df = AD.read_daily(src)
    df = df[(df.ts_ms >= a) & (df.ts_ms <= b)]
    if df.empty:
        raise SystemExit(f'{src.name}: {window or day}(한국 시각)에 해당하는 기록이 없습니다.')
    fr = AD.adapt(df, origin='foot', source_name=src.name)
    t0 = {'L': int(df[df.side == 'left'].ts_ms.min()) if (df.side == 'left').any() else 0,
          'R': int(df[df.side == 'right'].ts_ms.min()) if (df.side == 'right').any() else 0}
    segs, built = run_models(models, fr, cal)
    app = [x for x in replay(src) if a <= x['contactAt'] <= b]
    sides, rows = {}, []
    for side in ('L', 'R'):
        keys = [s.key for s in segs if s.side == side]
        parts = [built['model'][k][0] for k in keys if len(built['model'][k][0])]
        d = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=['t_on', 'valid'])
        d = d[d['valid']].copy() if len(d) else d
        if len(d):
            d['abs_on'] = d['t_on'] * 1000 + t0[side]
            d = d[(d['abs_on'] >= a) & (d['abs_on'] <= b)]
        ap = [x for x in app if x['side'] == side and x['isValid']]
        nm, na = len(d), len(ap)
        use = 'rule' if (na > 0 and nm < (1 - C.EVENT_DISAGREE_WARN) * na) else 'model'
        sides[side] = dict(model=nm, app=na, use=use)
        if use == 'rule':
            for x in ap:
                st = x['strideMs']
                rows.append(dict(side=side, stance_ms=x['stanceMs'], swing_ms=x['swingMs'], stride_ms=st,
                                 cadence_spm=120000.0 / st if st else None, heel_strike=1 if x['strikeType'] == 'heel' else 0))
        else:
            for r in d.itertuples():
                rows.append(dict(side=side, stance_ms=r.stance_s * 1000, swing_ms=r.swing_s * 1000, stride_ms=r.cycle_s * 1000,
                                 cadence_spm=r.cadence_spm, heel_strike=1 if r.strike_type == 'heel' else 0))
    total = sum(len(s.t) for s in segs)
    walk = sum(int(np.sum(np.asarray(s.activity) == 'flat_walk')) for s in segs if s.activity is not None)
    broken = {}
    for side, sd in (('L', 'left'), ('R', 'right')):
        part = df[df.side == sd]
        broken[side] = {ch: float((pd.to_numeric(part[ch], errors='coerce') < BROKEN_ADC).mean())
                        for ch in CHECKED_CHANNELS if len(part)}
    warnings, notes = compose_messages(sides, broken, cal.warnings)
    return dict(model_steps_left=sides['L']['model'], model_steps_right=sides['R']['model'],
                event_method_left=sides['L']['use'], event_method_right=sides['R']['use'],
                walking_share=round(walk / total, 4) if total else None, warnings=warnings, notes=notes,
                metrics=aggregate_metrics(rows), app_steps={s: sides[s]['app'] for s in sides},
                model_names=models.names, window=window, window_rows=len(df))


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
