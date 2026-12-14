"""개인 기준선(평소 보행)과 평소 대비 변화.

기준선: 평지 걷기 유효 걸음을 왼발·오른발 각각 BASELINE_STEPS_PER_SIDE(20)개 모으면 확정합니다.
        한 녹화에서 모자라면 다음 녹화의 걸음을 이어 붙입니다(baseline_pool.json).
변화 정도: (지금 세션 평균 − 기준선 평균) ÷ 기준선의 걸음 간 표준편차.
        |변화 정도| < 1 평소와 비슷, 1~2 조금 다름, ≥ 2 많이 다름 (경계는 config.CHANGE_LEVELS, 판단값).
        리듬 일정함·좌우 차이처럼 걸음 여러 개로 한 값을 내는 지표는 기준선 걸음을 부트스트랩해 표준편차를 구합니다.
정상/비정상 판정이 아니라 본인의 평소 기록과의 비교입니다 (MVP 가이드 v3.1).
"""
from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from . import config as C
from .gait_metrics import SESSION_METRICS, STEP_METRICS, gait_steps, session_metrics

# 한눈에 보는 요약에 쓰는 지표 (나머지도 change.csv에는 모두 들어감)
CORE_CHANGE = ['cadence_spm', 'cycle_s', 'stance_s', 'swing_s', 'stance_pct', 'peak_total', 'share_inner',
               'share_outer', 'share_heel', 'heel_to_fore_ms', 'impact_peak_g',
               'rhythm_cv', 'lr_stance_s', 'lr_impulse_total']


def safe_id(user: str) -> str:
    s = re.sub(r'[^0-9A-Za-z가-힣_-]+', '_', str(user)).strip('_')
    return s or 'unknown'


def user_dir(user: str) -> Path:
    return C.OURS_RESULTS_DIR / safe_id(user)


def load_session(sess_dir: Path) -> tuple[pd.DataFrame, np.ndarray]:
    steps = pd.read_csv(sess_dir / 'steps.csv', encoding='utf-8-sig', keep_default_na=False,
                        na_values=['', 'nan', 'NaN'])
    for c in ('label', 'activity', 'activity_pred', 'strike_type', 'roll_order', 'invalid_reason'):
        if c in steps.columns:
            steps[c] = steps[c].fillna('').astype(str)
    steps['valid'] = steps['valid'].astype(str).str.lower().isin(['true', '1'])
    P = np.load(sess_dir / 'profiles.npy')
    return steps, P


# ---------------------------------------------------------------- 기준선
def _pool_path(udir: Path) -> Path:
    return udir / 'baseline_pool.json'


def pool(udir: Path) -> list[str]:
    p = _pool_path(udir)
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else []


def add_to_pool(udir: Path, session_id: str):
    ids = pool(udir)
    if session_id not in ids:
        ids.append(session_id)
    _pool_path(udir).write_text(json.dumps(ids, ensure_ascii=False, indent=2), encoding='utf-8')


def load_baseline(udir: Path) -> dict | None:
    p = udir / 'baseline.json'
    if not p.exists():
        return None
    b = json.loads(p.read_text(encoding='utf-8'))
    return b if b.get('confirmed') else None


def reset_baseline(udir: Path) -> list[str]:
    """기준선과 모음 목록을 지우지 않고 이름을 바꿔 보관합니다."""
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    moved = []
    for name in ('baseline.json', 'baseline_pool.json'):
        p = udir / name
        if p.exists():
            q = udir / f'{p.stem}_old_{stamp}{p.suffix}'
            p.rename(q)
            moved.append(q.name)
    return moved


def build_baseline(udir: Path, user: str) -> dict:
    """모음 목록의 세션에서 평지 걷기 유효 걸음을 시간 순으로 발마다 N개 골라 기준선을 만듭니다."""
    N = C.BASELINE_STEPS_PER_SIDE
    parts, profs = [], []
    for order, sid in enumerate(pool(udir)):
        d = udir / 'sessions' / sid
        if not (d / 'steps.csv').exists():
            continue
        st, P = load_session(d)
        if st.empty:
            continue
        sel = gait_steps(st, C.BASELINE_ACTIVITIES)
        parts.append(st[sel].assign(session_id=sid, _order=order))
        profs.append(P[sel])
    S = pd.concat(parts, ignore_index=True) if parts else pd.DataFrame(columns=['side'])
    Pall = np.concatenate(profs) if profs else np.zeros((0, 3, C.PROFILE_POINTS))
    have = {s: int((S['side'] == s).sum()) for s in ('L', 'R')}
    status = dict(confirmed=False, user=user, steps_per_side=N, have=have, sessions=pool(udir),
                  updated_at=datetime.now().isoformat(timespec='seconds'))
    if min(have.values()) < N:
        (udir / 'baseline.json').write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding='utf-8')
        return status
    pick = np.concatenate([S.index[S['side'] == s].to_numpy()[np.lexsort((S.loc[S['side'] == s, 't_on'],
                                                                           S.loc[S['side'] == s, '_order']))][:N]
                           for s in ('L', 'R')])
    B, PB = S.loc[pick].reset_index(drop=True), Pall[pick]
    out = dict(status, confirmed=True, created_at=status['updated_at'],
               used_steps=B[['session_id', 'side', 't_on']].values.tolist(),
               activity_source=dict(label=int((B['label'] != '').sum()),
                                    model=int(((B['label'] == '') & (B['activity_pred'] != '')).sum()),
                                    none=int((B['activity'] == '').sum())),
               step_metrics={}, session_metrics={}, profile={}, strike_type_pct={},
               settings=dict(levels=list(C.CHANGE_LEVELS), sd_floor_rel=C.SD_FLOOR_REL,
                             activities=list(C.BASELINE_ACTIVITIES)))
    for side in ('L', 'R'):
        b = B[B['side'] == side]
        out['step_metrics'][side] = {m: dict(n=int(b[m].notna().sum()),
                                             mean=float(b[m].mean()) if b[m].notna().any() else None,
                                             sd=float(b[m].std(ddof=1)) if b[m].notna().sum() > 1 else None)
                                     for m in STEP_METRICS}
        pb = PB[(B['side'] == side).to_numpy()]
        out['profile'][side] = dict(mean=np.nanmean(pb, 0).round(4).tolist(), sd=np.nanstd(pb, 0, ddof=1).round(4).tolist())
        st = b['strike_type'][b['strike_type'] != '']
        out['strike_type_pct'][side] = {k: round(float(v) * 100, 1) for k, v in st.value_counts(normalize=True).items()}
    # 세션 단위 지표: 값 + 부트스트랩 표준편차
    val = session_metrics(B)
    rng = np.random.default_rng(C.SEED)
    iL, iR = np.flatnonzero(B['side'] == 'L'), np.flatnonzero(B['side'] == 'R')
    boots = [session_metrics(B.iloc[np.r_[rng.choice(iL, len(iL)), rng.choice(iR, len(iR))]])
             for _ in range(C.BOOTSTRAP_BASELINE)]
    for k, v in val.items():
        bs = np.array([x[k] for x in boots], float)
        out['session_metrics'][k] = dict(value=None if not np.isfinite(v) else float(v),
                                         sd=float(np.nanstd(bs, ddof=1)) if np.isfinite(bs).sum() > 1 else None)
    (udir / 'baseline.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    return out


# ---------------------------------------------------------------- 평소 대비 변화
def _level(d: float) -> tuple[int | None, str]:
    if d is None or not np.isfinite(d):
        return None, '비교 불가'
    k = int(abs(d) >= C.CHANGE_LEVELS[0]) + int(abs(d) >= C.CHANGE_LEVELS[1])
    return k, C.CHANGE_WORDS[k]


def _row(key, side, name, unit, cur, n, base_mean, base_sd, floor):
    if cur is None or not np.isfinite(cur) or base_mean is None:
        d = np.nan
    else:
        sd_eff = max(base_sd or 0.0, floor, C.SD_FLOOR_REL * abs(base_mean))
        d = (cur - base_mean) / sd_eff
    lv, word = _level(d)
    pct = ((cur - base_mean) / abs(base_mean) * 100      # 좌우 차이(0 근처 값)는 변화율이 뜻이 없어 비움
           if cur is not None and np.isfinite(cur) and base_mean not in (None, 0) and not key.startswith('lr_')
           else np.nan)
    return dict(metric=key, side=side, name=name, unit=unit, n_steps=n, current=cur, baseline=base_mean,
                baseline_sd=base_sd, change=None if not np.isfinite(d) else round(float(d), 2),
                change_pct=None if not np.isfinite(pct) else round(float(pct), 1),
                direction='' if not np.isfinite(d) else ('증가' if d > 0 else ('감소' if d < 0 else '같음')),
                level=lv, level_word=word, core=key in CORE_CHANGE)


def compare(baseline: dict, steps: pd.DataFrame, profiles: np.ndarray) -> tuple[pd.DataFrame, dict]:
    """지금 세션의 걷기 걸음 → 지표별 변화 정도 표와 요약."""
    sel = gait_steps(steps) if len(steps) else np.zeros(0, bool)
    g = steps[sel] if len(steps) else steps
    n = {s: int((g['side'] == s).sum()) if len(g) else 0 for s in ('L', 'R')}
    rows = []
    for side in ('L', 'R'):
        gs = g[g['side'] == side] if len(g) else g
        for m, (name, unit, floor) in STEP_METRICS.items():
            b = baseline['step_metrics'][side][m]
            v = gs[m].dropna() if len(gs) else pd.Series(dtype=float)
            rows.append(_row(m, side, name, unit, float(v.mean()) if len(v) else None, int(len(v)),
                             b['mean'], b['sd'], floor))
    cur_sess = session_metrics(g) if len(g) else {}
    for k, b in baseline['session_metrics'].items():
        side = k[-1] if k.endswith(('_L', '_R')) else '양발'
        base_key = k[:-2] if side in ('L', 'R') else k
        name, unit, floor = SESSION_METRICS[base_key]
        cur = cur_sess.get(k)
        rows.append(_row(base_key, side, name, unit, cur, n.get(side, min(n.values())) if side != '양발' else min(n.values()),
                         b['value'], b['sd'], floor))
    T = pd.DataFrame(rows)
    # 지지 구간 압력 곡선의 차이 (정규화 단위 RMSE, 수준 판정 없이 참고용)
    prof = {}
    for side in ('L', 'R'):
        pm = profiles[sel & (steps['side'] == side).to_numpy()] if len(steps) else profiles
        if len(pm) and baseline['profile'][side]['mean'] is not None:
            base = np.asarray(baseline['profile'][side]['mean'], float)
            curm = np.nanmean(pm, 0)
            prof[side] = {C.SENSORS[j]: round(float(np.sqrt(np.nanmean((curm[j] - base[j]) ** 2))), 4) for j in range(3)}
    core = T[T['core'] & T['level'].notna()]
    counts = {w: int((core['level_word'] == w).sum()) for w in C.CHANGE_WORDS}
    top = core.reindex(core['change'].abs().sort_values(ascending=False).index).head(5)
    provisional = min(n.values()) < C.COMPARE_MIN_STEPS_PER_SIDE
    head = (f"핵심 지표 {len(core)}개 중 " + ', '.join(f'{w} {c}개' for w, c in counts.items())
            + (f" (발마다 {C.COMPARE_MIN_STEPS_PER_SIDE}걸음 미만이라 잠정)" if provisional else ''))
    overall = dict(n_steps=n, provisional=provisional, counts=counts, headline=head,
                   top=top[['name', 'side', 'unit', 'baseline', 'current', 'change', 'change_pct', 'direction',
                            'level_word']].to_dict('records'),
                   profile_rmse=prof, baseline_created_at=baseline.get('created_at'))
    return T, overall


def append_history(udir: Path, session_id: str, T: pd.DataFrame, overall: dict):
    """사용자별 history.csv에 세션마다 한 줄 (핵심 지표의 변화 정도) → 변화 추이를 그릴 수 있음."""
    row = dict(session_id=session_id, at=datetime.now().isoformat(timespec='seconds'),
               n_L=overall['n_steps']['L'], n_R=overall['n_steps']['R'], provisional=overall['provisional'],
               **{f'n_{w}': c for w, c in overall['counts'].items()})
    for r in T[T['core']].itertuples():
        row[f'{r.metric}_{r.side}'] = r.change
    p = udir / 'history.csv'
    old = pd.read_csv(p, encoding='utf-8-sig') if p.exists() else pd.DataFrame()
    pd.concat([old, pd.DataFrame([row])], ignore_index=True).to_csv(p, index=False, encoding='utf-8-sig')
