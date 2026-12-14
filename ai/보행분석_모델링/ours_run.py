"""우리 인솔 데이터 분석 — 시연에서 대시보드가 저장한 CSV를 바로 분석합니다.

하는 일 (한 번 실행 = 녹화 파일 하나)
  1) 2점 보정: --calib 파일(발 들기 3초 + 두 발로 서기 3초)로 채널별 기준값을 구해 사용자 폴더에 저장
  2) 신호 정리: ADC → 전도도 → 정규화 압력, 100 Hz, 끊김에서 구간 나눔 (gait/ours.py)
  3) 동작 인식(과제 A 모델)과 닿음·떨어짐(과제 B 모델, 없으면 v3.1 규칙)
  4) 걸음별 센서 압력·보행 패턴 (gait/gait_metrics.py)
  5) 기준선이 없으면 평지 걷기 걸음을 모아 기준선을 만들고(발마다 20걸음), 있으면 평소 대비 변화를 계산
  결과: ours_results/<사용자>/sessions/<세션>/ 에 report.md, steps.csv, summary.json, change.csv, figure.png

예)
  python ours_run.py --user P01 --calib calib.csv                     # 사용 시작 보정만
  python ours_run.py --user P01 --frames walk1.csv                    # 기준선 모으기 (모자라면 다음 녹화에 이어서)
  python ours_run.py --user P01 --frames walk2.csv                    # 기준선이 있으면 평소 대비 변화
  python ours_run.py --user P01 --frames walk.csv --calib calib.csv   # 보정 + 분석 한 번에
  python ours_run.py --user P01 --watch "C:/Users/me/Downloads"       # 새 CSV가 생길 때마다 자동 분석
  python ours_run.py --user P01 --reset-baseline                      # 기준선을 보관하고 새로 모음
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL', '2')    # 시연 화면에 TensorFlow 안내 로그를 줄임
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from gait import baseline as BL
from gait import config as C
from gait import ours
from gait.gait_metrics import STEP_METRICS, compute_steps, rule_contacts, summarize

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(errors='replace', line_buffering=True)   # 표시 못 하는 문자에도 멈추지 않고, 로그 파일로 보내도 바로 기록


def parse(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--user', help='가명 ID (없으면 CSV의 participant 열)')
    p.add_argument('--frames', type=Path, nargs='*', default=[], help='분석할 frames CSV (여러 개면 순서대로)')
    p.add_argument('--calib', type=Path, help='2점 보정 녹화 CSV (발 들기 3초 + 두 발로 서기 3초)')
    p.add_argument('--zero-s', type=float, nargs=2, metavar=('시작', '끝'), help='보정 녹화에서 발 든 구간(초)')
    p.add_argument('--one-s', type=float, nargs=2, metavar=('시작', '끝'), help='보정 녹화에서 두 발로 선 구간(초)')
    p.add_argument('--mode', choices=['auto', 'baseline', 'compare', 'analyze'], default='auto',
                   help='auto: 기준선이 없으면 모으고, 있으면 비교')
    p.add_argument('--events', choices=['auto', 'model', 'rule'], default=C.EVENT_SOURCE)
    p.add_argument('--no-activity', action='store_true', help='과제 A 모델을 쓰지 않음 (라벨만 사용)')
    p.add_argument('--no-plot', action='store_true')
    p.add_argument('--reset-baseline', action='store_true')
    p.add_argument('--watch', type=Path, help='이 폴더에 새로 생기는 CSV를 자동 분석')
    p.add_argument('--pattern', default='*.csv', help='--watch에서 볼 파일 패턴')
    p.add_argument('--results', type=Path, default=C.OURS_RESULTS_DIR, help='결과 폴더 (기본 ours_results)')
    a = p.parse_args(argv)
    C.OURS_RESULTS_DIR = a.results
    return a


# ---------------------------------------------------------------- 모델 (한 번만 불러옴)
class Models:
    def __init__(self, a):
        from gait.inference import latest_artifact
        self.notes = []
        self.activity = self.contact = None
        if not a.no_activity:
            art = latest_artifact('A')
            if art is None:
                self.notes.append('과제 A 모델이 없어 동작은 대시보드 라벨만 씁니다.')
            else:
                from gait.inference import ActivityModel
                self.activity = ActivityModel(art)
                self.notes.append(f"과제 A 모델(동작 인식): {art['model']} ({art['path'].name}"
                                  + (', 빠른 점검 모델' if art['quick'] else '') + ')')
        if a.events in ('auto', 'model'):
            art = latest_artifact('B')
            if art is None:
                if a.events == 'model':
                    raise SystemExit('과제 B 모델이 없습니다. --events rule로 실행하세요.')
                self.notes.append('과제 B 모델이 없어 v3.1 규칙으로 걸음을 찾습니다.')
            else:
                try:
                    from gait.inference import ContactModel
                    self.contact = ContactModel(art)
                    self.notes.append(f"과제 B 모델(닿음·떨어짐): {art['model']} ({art['path'].name}"
                                      + (', 빠른 점검 모델' if art['quick'] else '') + ')')
                except Exception as e:                          # 백엔드 문제 등 → 규칙으로
                    if a.events == 'model':
                        raise
                    self.notes.append(f'과제 B 모델을 불러오지 못해 v3.1 규칙을 씁니다: {e}')
        else:
            self.notes.append('과제 B 모델을 쓰지 않음: v3.1 규칙 (--events rule)')


# ---------------------------------------------------------------- 한 파일 분석
def calibrate(a, udir: Path) -> ours.Calibration:
    df, info = ours.read_frames(a.calib)
    cal = ours.fit_calibration(df, info, zero_s=a.zero_s, one_s=a.one_s)
    cal.save(udir / 'calibration.json')
    print(f'\n[보정] {a.calib.name} → {udir / "calibration.json"}  ({cal.method})')
    for side in ('L', 'R'):
        if side in cal.zero:
            z, o = np.round(cal.zero[side], 2), np.round(cal.one[side], 2)
            print(f'  {side}  발 듦 {z.tolist()} µS   두 발로 섬 {o.tolist()} µS   (①②③)')
    for w in cal.warnings:
        print('  주의:', w)
    return cal


def analyze_file(path: Path, a, models: Models, user: str | None) -> dict:
    t0 = time.perf_counter()
    df, info = ours.read_frames(path)
    user = user or info.get('participant') or 'unknown'
    udir = BL.user_dir(user)
    udir.mkdir(parents=True, exist_ok=True)
    cal_path = udir / 'calibration.json'
    cal = ours.Calibration.load(cal_path) if cal_path.exists() else None
    segs, pinfo = ours.to_segments(df, info, cal)
    if not segs:
        raise SystemExit(f'{path.name}: 분석할 구간이 없습니다 ({pinfo["notes"]}).')

    # 동작 인식 + 닿음·떨어짐
    from gait.inference import rotations
    rot = rotations(segs)
    if models.activity is not None:
        for s in segs:
            s.activity = models.activity.label(s, rot[s.side])
    # 닿음·떨어짐: 발마다 모델과 v3.1 규칙으로 각각 걸음을 나눠 유효 걸음(지지·주기 범위 안) 수를 비교합니다.
    # auto는 모델(IG에서 시각이 더 정확)을 쓰되, 모델의 유효 걸음이 규칙보다 EVENT_DISAGREE_WARN 넘게 적으면 그 발은 규칙.
    # 근거: 빠른 점검 B 모델은 발을 들어도 압력이 안 내려가는 발에서 닿음을 놓친 사례가 있음
    # (IG val D2_P20 오른발: GAITRite 닿음 107개 중 33개). 규칙은 자동 기준선으로 이런 차이를 흡수합니다.
    warns = list(pinfo.get('calibration', {}).get('warnings', []))
    cand = {'rule_v31': {s.key: rule_contacts(s) for s in segs}}
    if models.contact is not None:
        cand['model_' + models.contact.art['model']] = models.contact.contacts(segs, rot)
    built = {src: {s.key: compute_steps(s, *ev[s.key], src) for s in segs} for src, ev in cand.items()}
    mname = next((k for k in cand if k != 'rule_v31'), None)
    source, counts, chosen = {}, {}, {}
    for side in ('L', 'R'):
        keys = [s.key for s in segs if s.side == side]
        nv = {src: sum(int(built[src][k][0]['valid'].sum()) if len(built[src][k][0]) else 0 for k in keys)
              for src in cand}
        counts[side] = {('model' if src != 'rule_v31' else 'rule'): n for src, n in nv.items()}
        use = mname if mname else 'rule_v31'
        if mname and a.events == 'auto' and nv['rule_v31'] > 0 \
                and nv[mname] < (1 - C.EVENT_DISAGREE_WARN) * nv['rule_v31']:
            use = 'rule_v31'
            warns.append(f'{side}: 모델의 유효 걸음이 규칙보다 크게 적어(모델 {nv[mname]}, 규칙 {nv["rule_v31"]}) '
                         '이 발은 v3.1 규칙을 썼습니다.')
        source[side] = use
        for k in keys:
            chosen[k] = built[use][k]
    parts = [chosen[s.key][0] for s in segs]
    profs = [chosen[s.key][1] for s in segs]
    steps = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()
    profiles = np.concatenate(profs) if profs else np.zeros((0, 3, C.PROFILE_POINTS))

    act_sec = {}
    for s in segs:
        lab = np.where(s.label != '', s.label, s.activity if s.activity is not None else '')
        for k, v in pd.Series(lab).replace('', '알 수 없음').value_counts().items():
            act_sec.setdefault(s.side, {})[k] = round(act_sec.get(s.side, {}).get(k, 0) + v / C.FS, 1)
    summary = summarize(steps, profiles, pinfo['seconds'], act_sec)
    # 꾸준히 걸으면 좌우 분당 걸음 수가 같아야 함 → 크게 다르면 한쪽 발의 걸음 검출(센서 압력이 발을 들어도
    # 안 내려가는 경우 등)을 의심. 그 발의 지표와 평소 대비 비교는 믿기 어렵습니다.
    ps = summary['per_side']
    cad = [ps[sd]['cadence_spm']['mean'] for sd in ('L', 'R')]
    sw = [ps[sd]['swing_s']['median'] for sd in ('L', 'R')]
    bad = []
    if None not in cad and abs(cad[0] - cad[1]) / np.mean(cad) > C.LR_CADENCE_WARN:
        bad.append(f'분당 걸음 수 L {cad[0]:.0f}, R {cad[1]:.0f}')
    if None not in sw and np.mean(sw) > 0 and abs(sw[0] - sw[1]) / np.mean(sw) > C.LR_SWING_WARN:
        bad.append(f'공중 시간 L {sw[0]:.2f}초, R {sw[1]:.2f}초')
    if bad:
        warns.append(f"좌우가 크게 다릅니다 ({'; '.join(bad)}). 한쪽 발의 걸음 검출이 잘못됐을 수 있으니 그 발 센서"
                     '(발을 들었을 때 압력이 0 근처로 내려가는지)와 보정을 확인하세요. 그 발의 지표와 평소 대비 비교는 믿기 어렵습니다.')

    sid = f"{datetime.now():%Y%m%d_%H%M%S}_{ours_stem(path)}"
    sdir = udir / 'sessions' / sid
    sdir.mkdir(parents=True, exist_ok=True)
    steps.to_csv(sdir / 'steps.csv', index=False, encoding='utf-8-sig')
    np.save(sdir / 'profiles.npy', profiles)

    # 기준선 / 비교
    base = BL.load_baseline(udir)
    mode = a.mode if a.mode != 'auto' else ('compare' if base else 'baseline')
    change, overall, bstatus = None, None, None
    if mode == 'baseline':
        BL.add_to_pool(udir, sid)
        bstatus = BL.build_baseline(udir, user)
        if bstatus['confirmed']:
            base = bstatus
    elif mode == 'compare':
        if base is None:
            warns.append('확정된 기준선이 없어 비교하지 못했습니다. 먼저 평지 걷기로 기준선을 모으세요.')
        else:
            change, overall = BL.compare(base, steps, profiles)
            change.to_csv(sdir / 'change.csv', index=False, encoding='utf-8-sig')
            BL.append_history(udir, sid, change, overall)

    meta = dict(user=user, session_id=sid, file=str(path), analyzed_at=datetime.now().isoformat(timespec='seconds'),
                mode=mode, source_info=info, processing=pinfo, event_source=source, contacts=counts,
                models=models.notes, warnings=warns, summary=summary, change=overall,
                baseline=None if bstatus is None else {k: bstatus[k] for k in ('confirmed', 'have', 'steps_per_side')},
                elapsed_s=round(time.perf_counter() - t0, 1))
    (sdir / 'summary.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2, default=_json), encoding='utf-8')
    write_report(sdir, meta, steps, change, base)
    if not a.no_plot:
        try:
            plot(sdir, summary, base, change)
        except Exception as e:                                      # 그림 실패는 분석을 막지 않음
            warns.append(f'그림을 만들지 못했습니다: {e}')
    print_console(meta, sdir, change)
    return meta


def ours_stem(path: Path) -> str:
    return BL.safe_id(path.stem)[:40]


def _json(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return None if not np.isfinite(o) else float(o)
    if isinstance(o, np.ndarray):
        return o.tolist()
    if isinstance(o, Path):
        return str(o)
    return str(o)


# ---------------------------------------------------------------- 보고서
def _fmt(v, nd=2):
    return '' if v is None or (isinstance(v, float) and not np.isfinite(v)) else f'{v:.{nd}f}'


_KO = {'heel': '뒤꿈치', 'midfoot': '중간', 'forefoot': '앞발', 'inner': '안쪽', 'outer': '바깥쪽'}


def _pct_text(d: dict | None, order: bool = False) -> str:
    """{'heel': 84.6, ...} → '뒤꿈치 84.6%, 중간 15.4%'. order=True면 'heel→outer→inner' 같은 키를 한글로."""
    if not d:
        return ''
    name = (lambda k: '→'.join(_KO.get(x, x) for x in k.split('→'))) if order else (lambda k: _KO.get(k, k))
    return ', '.join(f'{name(k)} {v:g}%' for k, v in d.items())


def write_report(sdir: Path, meta: dict, steps: pd.DataFrame, change: pd.DataFrame | None, base: dict | None):
    s = meta['summary']
    ps = s['per_side']
    L = [f"# 보행 분석 결과 · {meta['user']}", '',
         f"- 파일: `{Path(meta['file']).name}`  분석: {meta['analyzed_at']}",
         f"- 압력: {meta['processing']['pressure']}",
         '- 닿음·떨어짐: ' + ', '.join(f"{sd} {meta['event_source'][sd]} (유효 걸음 수 모델 "
                                       f"{meta['contacts'][sd].get('model', '-')}, 규칙 {meta['contacts'][sd]['rule']})"
                                       for sd in ('L', 'R')),
         *[f'- {n}' for n in meta['models']],
         '- 압력은 두 발로 섰을 때를 1로 둔 상대값입니다(kg·N 아님). 진단이 아니라 측정된 특징과 본인 평소와의 비교입니다.',
         '']
    if meta['warnings']:
        L += ['**주의**', ''] + [f'- {w}' for w in meta['warnings']] + ['']
    L += ['## 1. 동작 구성 (초)', '', '| 발 | ' + ' | '.join(['동작', '시간']) + ' |', '|---|---|---|']
    for side, d in s['activity_seconds'].items():
        for k, v in d.items():
            L.append(f'| {side} | {k} | {v} |')
    L += ['', f"걸음: 찾은 걸음 L {s['n_steps_detected']['L']} · R {s['n_steps_detected']['R']}, "
          f"유효 L {s['n_steps_valid']['L']} · R {s['n_steps_valid']['R']}, "
          f"분석에 쓴 걷기 걸음 L {s['n_steps_walk']['L']} · R {s['n_steps_walk']['R']}", '']
    L += ['## 2. 센서별 압력 (걷기 걸음 평균)', '',
          '| 지표 | 단위 | 왼발 | 오른발 |', '|---|---|---|---|']
    for m in [k for k in STEP_METRICS if k.split('_')[0] in ('peak', 'impulse', 'share', 'tpeak')]:
        name, unit, _ = STEP_METRICS[m]
        L.append(f"| {name} | {unit} | {_fmt(ps['L'][m]['mean'])} | {_fmt(ps['R'][m]['mean'])} |")
    L += ['', '## 3. 보행 패턴', '', '| 지표 | 단위 | 왼발 | 오른발 |', '|---|---|---|---|']
    for m in ['cadence_spm', 'cycle_s', 'stance_s', 'swing_s', 'stance_pct', 'heel_to_fore_ms',
              'inner_outer_ratio', 'impact_peak_g']:
        name, unit, _ = STEP_METRICS[m]
        L.append(f"| {name} | {unit} | {_fmt(ps['L'][m]['mean'])} | {_fmt(ps['R'][m]['mean'])} |")
    ss = s.get('session', {})
    L.append(f"| 리듬 일정함(주기 변동계수) | % | {_fmt(ss.get('rhythm_cv_L'), 1)} | {_fmt(ss.get('rhythm_cv_R'), 1)} |")
    L.append(f"| 착지 유형 비율 | % | {_pct_text(ps['L'].get('strike_type_pct'))} | "
             f"{_pct_text(ps['R'].get('strike_type_pct'))} |")
    L.append(f"| 발 굴림 순서 (최대 압력 시각 순) | % | {_pct_text(ps['L'].get('roll_order_pct'), True)} | "
             f"{_pct_text(ps['R'].get('roll_order_pct'), True)} |")
    L += ['', '좌우 차이 % = (왼발 − 오른발) ÷ 양발 평균 × 100: '
          + ', '.join(f"{STEP_METRICS[k[3:]][0]} {_fmt(v, 1)}" for k, v in ss.items() if k.startswith('lr_')), '']
    L += ['## 4. 평소 대비 변화', '']
    if change is not None:
        o = meta['change']
        L += [f"- {o['headline']}", f"- 기준선: {o['baseline_created_at']}, 이번 걷기 걸음 L {o['n_steps']['L']} · R {o['n_steps']['R']}",
              f"- 변화 정도 = (이번 평균 − 기준선 평균) ÷ 기준선 걸음 간 표준편차. |값| < {C.CHANGE_LEVELS[0]:g} 평소와 비슷, "
              f"< {C.CHANGE_LEVELS[1]:g} 조금 다름, 그 이상 많이 다름 (경계는 판단값)", '',
              '| 지표 | 발 | 기준선 | 이번 | 변화율 % | 변화 정도 | 판정 |', '|---|---|---|---|---|---|---|']
        T = change[change['core']].copy()
        T = T.reindex(T['change'].abs().sort_values(ascending=False, na_position='last').index)
        for r in T.itertuples():
            L.append(f'| {r.name} | {r.side} | {_fmt(r.baseline)} | {_fmt(r.current)} | {_fmt(r.change_pct, 1)} | '
                     f'{_fmt(r.change)} | {r.level_word} |')
        L += ['', '전체 지표는 change.csv에 있습니다.']
    elif meta['baseline'] is not None:
        b = meta['baseline']
        L += [f"- 기준선 {'확정' if b['confirmed'] else '모으는 중'}: 평지 걷기 유효 걸음 "
              f"L {b['have']['L']}/{b['steps_per_side']} · R {b['have']['R']}/{b['steps_per_side']}"]
        if not b['confirmed']:
            L.append('- 다음 녹화에서 평지를 더 걸으면 이어서 모읍니다.')
    else:
        L.append('- 비교하지 않았습니다 (--mode analyze 또는 기준선 없음).')
    (sdir / 'report.md').write_text('\n'.join(L) + '\n', encoding='utf-8')


def plot(sdir: Path, summary: dict, base: dict | None, change: pd.DataFrame | None):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib import font_manager
    have = {f.name for f in font_manager.fontManager.ttflist}
    plt.rcParams['font.family'] = [f for f in ('Malgun Gothic', 'AppleGothic', 'NanumGothic') if f in have] or ['DejaVu Sans']
    plt.rcParams['axes.unicode_minus'] = False
    ncol = 3 if change is not None else 2
    fig, ax = plt.subplots(1, ncol, figsize=(5.4 * ncol, 4.6),
                           gridspec_kw=dict(width_ratios=[1, 1, 1.25][:ncol]))
    x = np.linspace(0, 100, C.PROFILE_POINTS)
    colors = ['#2a6fdb', '#e08a1e', '#3a9d5d']
    for i, side in enumerate(('L', 'R')):
        pm = summary['profile'].get(side)
        if pm is None:
            ax[i].set_title(f'{"왼발" if side == "L" else "오른발"}: 걷기 걸음 없음')
            continue
        for j, name in enumerate(C.SENSORS):
            ax[i].plot(x, pm[j], color=colors[j], lw=2, label=C.SENSOR_KO[name])
            if base and base.get('profile', {}).get(side):
                bm, bs = np.asarray(base['profile'][side]['mean'][j]), np.asarray(base['profile'][side]['sd'][j])
                ax[i].plot(x, bm, color=colors[j], lw=1, ls='--')
                ax[i].fill_between(x, bm - bs, bm + bs, color=colors[j], alpha=0.12, lw=0)
        ax[i].set_title(('왼발' if side == 'L' else '오른발') + ' 지지 구간 압력 (실선 이번, 점선·띠 기준선)', fontsize=10)
        ax[i].set_xlabel('지지 시간 (%)')
        ax[i].set_ylabel('정규화 압력 (두 발로 섬 = 1)')
        ax[i].legend(fontsize=8)
        ax[i].grid(alpha=0.3)
    if change is not None:
        T = change[change['core'] & change['change'].notna()].copy()
        T['lab'] = T['name'].str.split('(').str[0].str.strip() + ' ' + T['side']
        T = T.reindex(T['change'].abs().sort_values().index)
        col = ['#9aa5b1' if lv == 0 else ('#e0a21e' if lv == 1 else '#d64545') for lv in T['level']]
        ax[2].barh(T['lab'], T['change'], color=col)
        for v in (-C.CHANGE_LEVELS[1], -C.CHANGE_LEVELS[0], C.CHANGE_LEVELS[0], C.CHANGE_LEVELS[1]):
            ax[2].axvline(v, color='#888', lw=0.8, ls=':')
        ax[2].axvline(0, color='#333', lw=0.8)
        ax[2].set_title('평소 대비 변화 정도 (회색 비슷 · 노랑 조금 · 빨강 많이)', fontsize=10)
        ax[2].tick_params(axis='y', labelsize=7)
    fig.tight_layout()
    fig.savefig(sdir / 'figure.png', dpi=130)
    plt.close(fig)


def print_console(meta: dict, sdir: Path, change):
    s = meta['summary']
    print(f"\n[{meta['user']}] {Path(meta['file']).name} → {sdir}  ({meta['elapsed_s']} 초)")
    print(f"  닿음·떨어짐: L {meta['event_source']['L']}, R {meta['event_source']['R']}   "
          f"걷기 걸음 L {s['n_steps_walk']['L']} · R {s['n_steps_walk']['R']}")
    for side in ('L', 'R'):
        p = s['per_side'][side]
        if p['cadence_spm']['mean'] is None:
            continue
        sh = ' '.join(f"{C.SENSOR_KO[n]} {p[f'share_{n}']['mean']:.0f}%" for n in C.SENSORS
                      if p[f'share_{n}']['mean'] is not None)
        print(f"  {side}: 분당 {p['cadence_spm']['mean']:.0f}걸음, 지지 {p['stance_s']['mean']:.2f}초, "
              f"공중 {p['swing_s']['mean']:.2f}초 | 압력 분담 {sh}")
    if change is not None:
        o = meta['change']
        print('  평소 대비:', o['headline'])
        for t in o['top'][:3]:
            how = (f"{t['direction']} {_fmt(abs(t['change_pct']), 1)}%" if _fmt(t['change_pct'], 1) else
                   f"평소 {_fmt(t['baseline'], 1)} → 이번 {_fmt(t['current'], 1)} {t['unit']}")   # 좌우 차이는 변화율 대신 값
            print(f"    - {t['name']} ({t['side']}): {how} → {t['level_word']}")
    elif meta['baseline'] is not None:
        b = meta['baseline']
        print(f"  기준선 {'확정' if b['confirmed'] else '모으는 중'}: L {b['have']['L']}/{b['steps_per_side']}, "
              f"R {b['have']['R']}/{b['steps_per_side']}")
    for w in meta['warnings']:
        print('  주의:', w)


# ---------------------------------------------------------------- 폴더 감시
def watch(a, models):
    seen = {p.resolve() for p in a.watch.glob(a.pattern)}
    print(f'{a.watch} 감시 중 (기존 파일 {len(seen)}개는 건너뜀). 끝내려면 Ctrl+C')
    try:
        while True:
            for p in sorted(a.watch.glob(a.pattern), key=lambda q: q.stat().st_mtime):
                rp = p.resolve()
                if rp in seen or time.time() - p.stat().st_mtime < 2:     # 아직 쓰는 중일 수 있음
                    continue
                seen.add(rp)
                try:
                    analyze_file(p, a, models, a.user)
                except (Exception, SystemExit) as e:
                    print(f'  {p.name}: 분석 실패 - {e}')
            time.sleep(2)
    except KeyboardInterrupt:
        print('감시를 멈췄습니다.')


def main(argv=None):
    a = parse(argv)
    if not (a.frames or a.calib or a.watch or a.reset_baseline):
        raise SystemExit('--frames, --calib, --watch, --reset-baseline 중 하나가 필요합니다. -h로 도움말을 보세요.')
    if (a.calib or a.reset_baseline or a.watch) and not a.user:
        raise SystemExit('--calib, --reset-baseline, --watch에는 --user가 필요합니다.')
    if a.reset_baseline:
        moved = BL.reset_baseline(BL.user_dir(a.user))
        print('기준선 보관:', ', '.join(moved) if moved else '보관할 기준선이 없습니다.')
    if a.calib:
        udir = BL.user_dir(a.user)
        udir.mkdir(parents=True, exist_ok=True)
        calibrate(a, udir)
    if a.frames or a.watch:
        models = Models(a)
        for n in models.notes:
            print(n)
        for f in a.frames:
            analyze_file(f, a, models, a.user)
        if a.watch:
            watch(a, models)


# 노트북에서는 커널 인자 때문에 argparse가 실패하므로 NB_ARGS를 직접 넘깁니다.
NB_ARGS = ['--help']

if __name__ == '__main__':
    main(NB_ARGS if 'ipykernel' in sys.modules else None)
