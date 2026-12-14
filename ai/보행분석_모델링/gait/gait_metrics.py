"""걸음 단위 보행 지표: 센서별 압력과 보행 패턴 (MVP 가이드 v3.1 계산 규칙의 3센서판).

닿음·떨어짐 시각(과제 B 모델 또는 v3.1 규칙)으로 걸음을 나눈 뒤, 걸음마다 다음을 계산합니다.
  센서별 압력  최대 압력, 누적 압력(정규화값 × 초), 압력 분담(%), 최대 압력 시점(지지 시간 %)
  보행 패턴    지지·공중 시간, 걸음 주기, 분당 걸음 수, 지지 비율, 착지 유형, 발 굴림 순서,
               뒤꿈치→앞발 이동 시간, 안쪽/바깥쪽 비율, 착지 충격
압력은 그 사람이 두 발로 섰을 때를 1로 둔 상대값입니다(kg·N 아님). 진단이 아닌 측정된 특징의 설명입니다.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import config as C
from .ours import Segment

S_IN, S_OUT, S_HEEL = 0, 1, 2

# 키: (이름, 단위, 표준편차 하한). 하한은 평소 대비 변화 계산에서 기준선 표준편차가 너무 작을 때 씀 (판단값)
STEP_METRICS = {
    'cadence_spm':       ('분당 걸음 수', '걸음/분', 1.0),
    'cycle_s':           ('걸음 주기', '초', 0.01),
    'stance_s':          ('지지 시간', '초', 0.01),
    'swing_s':           ('공중 시간', '초', 0.01),
    'stance_pct':        ('지지 비율', '% (주기 대비)', 0.5),
    'peak_inner':        ('최대 압력 · 앞발 안쪽(①)', '정규화', 0.02),
    'peak_outer':        ('최대 압력 · 앞발 바깥쪽(②)', '정규화', 0.02),
    'peak_heel':         ('최대 압력 · 뒤꿈치(③)', '정규화', 0.02),
    'peak_total':        ('최대 압력 · 발 전체', '정규화', 0.02),
    'impulse_inner':     ('누적 압력 · 앞발 안쪽(①)', '정규화×초', 0.01),
    'impulse_outer':     ('누적 압력 · 앞발 바깥쪽(②)', '정규화×초', 0.01),
    'impulse_heel':      ('누적 압력 · 뒤꿈치(③)', '정규화×초', 0.01),
    'impulse_total':     ('누적 압력 · 발 전체', '정규화×초', 0.01),
    'share_inner':       ('압력 분담 · 앞발 안쪽(①)', '%', 1.0),
    'share_outer':       ('압력 분담 · 앞발 바깥쪽(②)', '%', 1.0),
    'share_heel':        ('압력 분담 · 뒤꿈치(③)', '%', 1.0),
    'tpeak_inner':       ('최대 압력 시점 · 앞발 안쪽(①)', '% (지지 시간 대비)', 2.0),
    'tpeak_outer':       ('최대 압력 시점 · 앞발 바깥쪽(②)', '% (지지 시간 대비)', 2.0),
    'tpeak_heel':        ('최대 압력 시점 · 뒤꿈치(③)', '% (지지 시간 대비)', 2.0),
    'heel_to_fore_ms':   ('뒤꿈치→앞발 이동 시간', 'ms', 5.0),
    'inner_outer_ratio': ('안쪽/바깥쪽 비율', '배', 0.02),
    'impact_peak_g':     ('착지 충격', 'g', 0.05),
}
# 세션 단위 지표 (걸음 여러 개로 한 값): (이름, 단위, 하한)
SESSION_METRICS = {
    'rhythm_cv':          ('리듬 일정함(주기 변동계수, 작을수록 일정)', '%', 0.5),
    'lr_stance_s':        ('좌우 차이 · 지지 시간', '% (양수 = 왼발이 큼)', 1.0),
    'lr_swing_s':         ('좌우 차이 · 공중 시간', '% (양수 = 왼발이 큼)', 1.0),
    'lr_impulse_total':   ('좌우 차이 · 누적 압력', '% (양수 = 왼발이 큼)', 1.0),
    'lr_peak_total':      ('좌우 차이 · 최대 압력', '% (양수 = 왼발이 큼)', 1.0),
    'heel_strike_pct':    ('뒤꿈치 착지 비율', '%', 5.0),
}
LR_METRICS = ['stance_s', 'swing_s', 'impulse_total', 'peak_total']


# ---------------------------------------------------------------- v3.1 규칙 (3채널)
def rule_contacts(seg: Segment) -> tuple[np.ndarray, np.ndarray]:
    """발 전체 정규화 합 − 자동 기준선(직전 4초 최솟값, 0.5초마다 갱신) > 0.15 → 닿음, < 0.08 → 떨어짐.
    전처리 S7과 같은 규칙이며, 압력 하나라도 결측이면 떨어짐으로 봅니다."""
    tot = seg.P.sum(1)
    n = len(tot)
    blk = max(1, int(round(C.RULE_BASELINE_UPDATE_S * C.FS)))
    nb = int(round(C.RULE_BASELINE_WIN_S / C.RULE_BASELINE_UPDATE_S))
    nblk = int(np.ceil(n / blk))
    bmin = np.array([np.nanmin(tot[k * blk:(k + 1) * blk]) if np.isfinite(tot[k * blk:(k + 1) * blk]).any()
                     else np.inf for k in range(nblk)])
    base = np.zeros(n)
    for k in range(nblk):
        prev = bmin[max(0, k - nb):k] if k > 0 else bmin[:1]
        b = prev.min()
        base[k * blk:(k + 1) * blk] = b if np.isfinite(b) else 0.0
    v = tot - base
    state = np.zeros(n, bool)
    cur = False
    for i in range(n):
        if not np.isfinite(v[i]):
            cur = False
        elif cur and v[i] < C.RULE_OFF:
            cur = False
        elif not cur and v[i] > C.RULE_ON:
            cur = True
        state[i] = cur
    d = np.diff(state.astype(np.int8))
    return seg.t[1:][d == 1], seg.t[1:][d == -1]


# ---------------------------------------------------------------- 걸음 지표
def _mode(x: np.ndarray) -> str:
    x = [v for v in x if isinstance(v, str) and v]
    return max(set(x), key=x.count) if x else ''


def _first(mask: np.ndarray) -> int:
    i = np.flatnonzero(mask)
    return int(i[0]) if i.size else -1


def compute_steps(seg: Segment, on: np.ndarray, off: np.ndarray, source: str) -> tuple[pd.DataFrame, np.ndarray]:
    """구간 하나의 걸음 표와 지지 구간 압력 곡선[걸음, 3, PROFILE_POINTS]."""
    idx = lambda tt: int(np.clip(round((tt - seg.t[0]) * C.FS), 0, len(seg.t) - 1))  # noqa: E731
    on, off = np.sort(on), np.sort(off)
    rows, profs = [], []
    win = int(round(C.STRIKE_WIN_S * C.FS))
    for k, t_on in enumerate(on):
        t_next = on[k + 1] if k + 1 < len(on) else np.nan
        cand = off[(off > t_on) & ((off < t_next) if np.isfinite(t_next) else True)]
        if cand.size == 0:
            continue
        t_off = cand[0]
        i0, i1 = idx(t_on), idx(t_off)
        i2 = idx(t_next) if np.isfinite(t_next) else len(seg.t)
        if i1 - i0 < 2:
            continue
        Ps = seg.P[i0:i1]
        stance, cycle = t_off - t_on, t_next - t_on
        r = dict(side=seg.side, segment=seg.key, t_on=round(t_on, 3), t_off=round(t_off, 3),
                 t_next_on=round(t_next, 3) if np.isfinite(t_next) else np.nan, event_source=source,
                 stance_s=stance, swing_s=t_next - t_off, cycle_s=cycle,
                 cadence_spm=120.0 / cycle if cycle > 0 else np.nan,      # 가이드 v3.1: 한 주기에 좌우 2걸음
                 stance_pct=stance / cycle * 100 if cycle > 0 else np.nan)
        # 센서별 압력
        dt = 1.0 / C.FS
        imp = np.nansum(Ps, 0) * dt
        for j, name in enumerate(C.SENSORS):
            col = Ps[:, j]
            ok = np.isfinite(col).any()
            r[f'peak_{name}'] = float(np.nanmax(col)) if ok else np.nan
            r[f'mean_{name}'] = float(np.nanmean(col)) if ok else np.nan
            r[f'impulse_{name}'] = float(imp[j]) if ok else np.nan
            r[f'tpeak_{name}'] = float(np.nanargmax(col) / max(len(col) - 1, 1) * 100) if ok else np.nan
            r[f'sat_{name}'] = float(seg.adc_sat[i0:i1, j].mean())
        tot = Ps.sum(1)
        r['peak_total'] = float(np.nanmax(tot)) if np.isfinite(tot).any() else np.nan
        r['impulse_total'] = float(np.nansum(imp))
        for j, name in enumerate(C.SENSORS):
            r[f'share_{name}'] = r[f'impulse_{name}'] / r['impulse_total'] * 100 if r['impulse_total'] > 0 else np.nan
        # 착지 유형: 가장 먼저 STRIKE_THR를 넘은 부위, 20 ms 안에 다른 부위도 넘으면 중간 착지
        fore = np.fmax(Ps[:, S_IN], Ps[:, S_OUT])
        th, tf = _first(Ps[:, S_HEEL] > C.STRIKE_THR), _first(fore > C.STRIKE_THR)
        firsts = [x for x in (th, tf) if x >= 0]
        if firsts:
            t0 = min(firsts)
            heel_in, fore_in = 0 <= th <= t0 + win, 0 <= tf <= t0 + win
            r['strike_type'] = 'midfoot' if heel_in and fore_in else ('heel' if heel_in else 'forefoot')
        else:
            r['strike_type'] = ''
        # 발 굴림: 최댓값에 이른 시각의 순서 (포화로 평평하면 그 구간의 시작, argmax가 첫 위치를 줌)
        if np.isfinite(Ps).all():
            tp = Ps.argmax(0)
            r['roll_order'] = '→'.join(C.SENSORS[j] for j in np.argsort(tp, kind='stable'))
            r['heel_to_fore_ms'] = float((fore.argmax() - Ps[:, S_HEEL].argmax()) * dt * 1000)
        else:
            r['roll_order'], r['heel_to_fore_ms'] = '', np.nan
        sat_ok = max(r['sat_inner'], r['sat_outer']) <= C.SAT_STEP_MAX
        r['inner_outer_ratio'] = (r['impulse_inner'] / r['impulse_outer']
                                  if sat_ok and r['impulse_outer'] > 0 else np.nan)
        # 착지 충격
        a = seg.acc[max(0, i0 - int(C.IMPACT_WIN_S * C.FS)):i0 + int(C.IMPACT_WIN_S * C.FS) + 1]
        r['impact_peak_g'] = float(np.nanmax(np.linalg.norm(a, axis=1))) if np.isfinite(a).all(1).any() else np.nan
        # 유효 걸음 (S7과 같은 범위 + 끊김·결측 없음)
        reasons = []
        if not (C.STEP_STANCE_S[0] <= stance <= C.STEP_STANCE_S[1]):
            reasons.append('지지 시간 범위 밖')
        if not np.isfinite(cycle):
            reasons.append('다음 닿음 없음')
        elif not (C.STEP_CYCLE_S[0] <= cycle <= C.STEP_CYCLE_S[1]):
            reasons.append('주기 범위 밖')
        if not seg.valid[i0:i2].all():
            reasons.append('측정 끊김')
        if not np.isfinite(Ps).all():
            reasons.append('압력 결측')
        r['valid'] = not reasons
        r['invalid_reason'] = ', '.join(reasons)
        r['label'] = _mode(seg.label[i0:i1])
        r['activity_pred'] = _mode(seg.activity[i0:i1]) if seg.activity is not None else ''
        r['activity'] = r['label'] or r['activity_pred']
        rows.append(r)
        u = np.linspace(0, 1, C.PROFILE_POINTS)
        x = np.linspace(0, 1, len(Ps))
        profs.append(np.stack([np.interp(u, x, Ps[:, j]) if np.isfinite(Ps[:, j]).all()
                               else np.full(C.PROFILE_POINTS, np.nan) for j in range(3)]))
    df = pd.DataFrame(rows)
    P = np.stack(profs) if profs else np.zeros((0, 3, C.PROFILE_POINTS))
    return df, P


def gait_steps(steps: pd.DataFrame, activities=C.WALK_ACTIVITIES) -> np.ndarray:
    """보행 요약·비교에 쓸 걸음: 유효하고, 동작이 걷기이거나 동작 정보가 없는 걸음."""
    if steps.empty:
        return np.zeros(0, bool)
    act = steps['activity'].fillna('')
    return (steps['valid'] & (act.isin(activities) | (act == ''))).to_numpy()


# ---------------------------------------------------------------- 세션 요약
def session_metrics(steps: pd.DataFrame) -> dict:
    """걸음 표(이미 고른 걸음) → 세션 단위 지표."""
    out = {}
    for side in ('L', 'R'):
        c = steps.loc[steps['side'] == side, 'cycle_s'].dropna()
        out[f'rhythm_cv_{side}'] = float(c.std(ddof=1) / c.mean() * 100) if len(c) >= 3 else np.nan
        st = steps.loc[steps['side'] == side, 'strike_type']
        st = st[st != '']
        out[f'heel_strike_pct_{side}'] = float((st == 'heel').mean() * 100) if len(st) else np.nan
    for m in LR_METRICS:
        L = steps.loc[steps['side'] == 'L', m].mean()
        R = steps.loc[steps['side'] == 'R', m].mean()
        out[f'lr_{m}'] = float((L - R) / ((L + R) / 2) * 100) if np.isfinite(L + R) and (L + R) > 0 else np.nan
    return out


def summarize(steps: pd.DataFrame, profiles: np.ndarray, seg_seconds: dict, activity_seconds: dict) -> dict:
    """세션 요약 (summary.json): 발별 센서 압력·보행 패턴, 좌우 차이, 동작 시간."""
    sel = gait_steps(steps)
    g = steps[sel] if len(steps) else steps
    out = dict(n_steps_detected={s: int((steps['side'] == s).sum()) if len(steps) else 0 for s in ('L', 'R')},
               n_steps_valid={s: int(((steps['side'] == s) & steps['valid']).sum()) if len(steps) else 0
                              for s in ('L', 'R')},
               n_steps_walk={s: int((g['side'] == s).sum()) if len(g) else 0 for s in ('L', 'R')},
               seconds=seg_seconds, activity_seconds=activity_seconds, per_side={}, profile={})
    for side in ('L', 'R'):
        gs = g[g['side'] == side] if len(g) else g
        d = {}
        for m in STEP_METRICS:
            v = gs[m].dropna() if len(gs) else pd.Series(dtype=float)
            d[m] = dict(n=int(len(v)), mean=float(v.mean()) if len(v) else None,
                        sd=float(v.std(ddof=1)) if len(v) > 1 else None, median=float(v.median()) if len(v) else None)
        if len(gs):
            st = gs['strike_type'][gs['strike_type'] != '']
            d['strike_type_pct'] = {k: round(float(v) * 100, 1) for k, v in st.value_counts(normalize=True).items()}
            ro = gs['roll_order'][gs['roll_order'] != '']
            d['roll_order_pct'] = {k: round(float(v) * 100, 1) for k, v in ro.value_counts(normalize=True).items()}
        out['per_side'][side] = d
        pm = profiles[sel & (steps['side'] == side).to_numpy()] if len(steps) else profiles
        out['profile'][side] = (np.nanmean(pm, 0).round(4).tolist() if len(pm) else None)
    out['session'] = session_metrics(g) if len(g) else {}
    return out
