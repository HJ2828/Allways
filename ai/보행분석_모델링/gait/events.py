"""과제 B(걸음 이벤트): IG 프레임 → 100 Hz 시퀀스와 GAITRite 정답, 확률 → 이벤트, 이벤트 매칭·F1.

정답 구간: (세션, 발)마다 GAITRite 첫 닿음 ~ 마지막 떨어짐. 이 구간 안에서는 그 발의 모든 닿음이 매트에 기록되므로
샘플마다 닿음(1)/떨어짐(0) 정답을 만들 수 있고, 구간 밖 샘플은 손실에서 뺍니다(가중치 0).
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from . import config as C
from .data import load_norm_stats


@dataclass
class Seq:
    session_id: str
    side: str
    subject_id: str
    split: str
    t: np.ndarray          # [n] 초 (세션 시각, GAITRite와 같은 기준)
    X: np.ndarray          # [n, 9] z-score, 결측은 0
    y: np.ndarray          # [n] 닿음 1 / 떨어짐 0
    w: np.ndarray          # [n] 정답 구간 안이면 1
    region: tuple[float, float]
    on: np.ndarray         # GAITRite 닿음 시각
    off: np.ndarray        # GAITRite 떨어짐 시각

    @property
    def key(self):
        return (self.session_id, self.side)


def build_ig_sequences() -> list[Seq]:
    split_map = pd.read_csv(C.TABLES_DIR / 'split.csv', dtype=str).set_index('subject_id')['split'].to_dict()
    mean, std = load_norm_stats()[C.B_DATASET]
    gr = pd.read_parquet(C.TABLES_DIR / 'gaitrite_events.parquet')
    ses = pd.read_parquet(C.TABLES_DIR / 'sessions.parquet')
    ses = ses[ses['dataset'] == C.B_DATASET].set_index(['session_id', 'side'])
    cols = ['subject_id', 'session_id', 'side', 'sample_idx', 't_ms'] + C.FEATURES
    fr = pd.read_parquet(C.FRAMES_DIR / f'frames_{C.B_DATASET}.parquet', columns=cols,
                         filters=[('session_id', 'in', sorted(gr['session_id'].unique()))])
    fr['session_id'] = fr['session_id'].astype(str)
    fr['side'] = fr['side'].astype(str)
    fr['subject_id'] = fr['subject_id'].astype(str)
    ev_groups = {k: g for k, g in gr.groupby(['session_id', 'side'])}
    out = []
    for (sid, side), g in fr.groupby(['session_id', 'side'], sort=False):
        ev = ev_groups.get((sid, side))
        if ev is None or (sid, side) not in ses.index:
            continue
        T, fs = float(ses.loc[(sid, side), 'duration_s']), float(ses.loc[(sid, side), 'fs'])
        ev = ev[(ev['t_on_s'] > C.B_EDGE_MARGIN_S) & (ev['t_off_s'] < T - C.B_EDGE_MARGIN_S)].sort_values('t_on_s')
        if ev.empty:
            continue
        g = g.sort_values('sample_idx')
        t = g['t_ms'].to_numpy(np.float64) / 1000.0
        if len(t) < 2 or np.any(np.diff(t) <= 0):
            continue
        raw = np.column_stack(
            [g[c].to_numpy(np.float64, na_value=np.nan) for c in C.FEATURES[:3]]
            + [g[c].to_numpy(np.float64, na_value=np.nan) / C.ACC_LSB_PER_G for c in C.FEATURES[3:6]]
            + [g[c].to_numpy(np.float64, na_value=np.nan) / C.GYRO_LSB_PER_DPS for c in C.FEATURES[6:9]])
        grid = t[0] + np.arange(int(np.floor((t[-1] - t[0]) * C.FS)) + 1) / C.FS
        X = np.zeros((len(grid), C.N_FEATURES), np.float32)
        for j in range(C.N_FEATURES):
            ok = np.isfinite(raw[:, j])
            if ok.sum() >= 2:
                X[:, j] = (np.interp(grid, t[ok], raw[ok, j]) - mean[j]) / std[j]
        near = np.abs(grid - t[np.clip(np.searchsorted(t, grid), 0, len(t) - 1)])
        near = np.minimum(near, np.abs(grid - t[np.clip(np.searchsorted(t, grid) - 1, 0, len(t) - 1)]))
        valid = near <= 1.5 / fs                          # 기록 끊김 구간은 정답에서 뺌
        on, off = ev['t_on_s'].to_numpy(), ev['t_off_s'].to_numpy()
        y = np.zeros(len(grid), np.float32)
        for a, b in zip(on, off):
            y[(grid >= a) & (grid < b)] = 1.0
        region = (float(on.min()), float(off.max()))
        w = ((grid >= region[0]) & (grid <= region[1]) & valid).astype(np.float32)
        subj = str(g['subject_id'].iloc[0])
        out.append(Seq(sid, side, subj, split_map[subj], grid, X, y, w, region, on, off))
    return out


# ---------------------------------------------------------------- 확률 → 이벤트
def _runs(s: np.ndarray):
    """bool 배열의 연속 구간 (시작, 끝, 값)."""
    edges = np.flatnonzero(np.diff(s.astype(np.int8))) + 1
    starts = np.r_[0, edges]
    ends = np.r_[edges, len(s)]
    return starts, ends, s[starts]


def probs_to_events(p: np.ndarray, t: np.ndarray, on_thr=C.B_ON_THR, off_thr=C.B_OFF_THR,
                    min_stance=C.B_MIN_STANCE_S, min_swing=C.B_MIN_SWING_S):
    """히스테리시스로 닿음 상태를 만들고, 너무 짧은 닿음·떨어짐을 지운 뒤 경계 시각을 이벤트로."""
    s = np.zeros(len(p), bool)
    cur = p[0] >= 0.5
    for i, v in enumerate(p):
        if cur and v < off_thr:
            cur = False
        elif not cur and v >= on_thr:
            cur = True
        s[i] = cur
    for val, min_s in ((True, min_stance), (False, min_swing)):
        st, en, vals = _runs(s)
        for a, b, v in zip(st, en, vals):
            if v == val and (b - a) / C.FS < min_s and a > 0 and b < len(s):
                s[a:b] = not val
    d = np.diff(s.astype(np.int8))
    return t[1:][d == 1], t[1:][d == -1]


# ---------------------------------------------------------------- 매칭·F1
def _match(pred: np.ndarray, true: np.ndarray, tol: float):
    pred = np.sort(pred)
    used = np.zeros(len(pred), bool)
    errs = []
    for tt in np.sort(true):
        cand = np.flatnonzero(~used & (np.abs(pred - tt) <= tol))
        if cand.size:
            j = cand[np.argmin(np.abs(pred[cand] - tt))]
            used[j] = True
            errs.append(pred[j] - tt)
    tp = len(errs)
    return tp, len(pred) - tp, len(true) - tp, errs


def event_counts(seqs: list[Seq], pred: dict) -> pd.DataFrame:
    """pred: key → (닿음 시각, 떨어짐 시각). 정답 구간 안의 예측만 셉니다."""
    rows = []
    for s in seqs:
        on_p, off_p = pred.get(s.key, (np.array([]), np.array([])))
        a, b = s.region
        for tol in C.B_TOLS_S:
            for kind, p, tr in (('on', on_p[(on_p >= a - tol) & (on_p <= b)], s.on),
                                ('off', off_p[(off_p >= a) & (off_p <= b + tol)], s.off)):
                tp, fp, fn, errs = _match(p, tr, tol)
                rows.append(dict(subject_id=s.subject_id, session_id=s.session_id, side=s.side, tol=tol, kind=kind,
                                 tp=tp, fp=fp, fn=fn, abs_err_sum=float(np.abs(errs).sum()) if errs else 0.0))
    return pd.DataFrame(rows)


def summarize(counts: pd.DataFrame) -> dict:
    out = {}
    for (tol, kind), g in counts.groupby(['tol', 'kind']):
        tp, fp, fn = g['tp'].sum(), g['fp'].sum(), g['fn'].sum()
        tag = f'{kind}{int(round(tol * 1000))}'
        out[f'f1_{tag}'] = 2 * tp / max(2 * tp + fp + fn, 1)
        out[f'recall_{tag}'] = tp / max(tp + fn, 1)
        out[f'precision_{tag}'] = tp / max(tp + fp, 1)
        out[f'mae_ms_{tag}'] = 1000 * g['abs_err_sum'].sum() / max(tp, 1)
    ms = int(round(C.B_PRIMARY_TOL * 1000))
    out['primary'] = (out[f'f1_on{ms}'] + out[f'f1_off{ms}']) / 2
    return out


def primary_by_bootstrap(counts: pd.DataFrame, subject_draws: list[np.ndarray]) -> np.ndarray:
    """사람 단위 재표본마다 주 지표. subject_draws는 후보끼리 공유해 짝지은 차이를 냅니다."""
    ms = C.B_PRIMARY_TOL
    c = counts[np.isclose(counts['tol'], ms)]
    per = c.groupby(['subject_id', 'kind'])[['tp', 'fp', 'fn']].sum().unstack('kind').fillna(0)
    subs = per.index.to_numpy()
    vals = []
    for draw in subject_draws:
        g = per.loc[subs[draw]].sum()
        f1 = [2 * g[('tp', k)] / max(2 * g[('tp', k)] + g[('fp', k)] + g[('fn', k)], 1) for k in ('on', 'off')]
        vals.append(np.mean(f1))
    return np.array(vals)


def rule_events() -> dict:
    """v3.1 규칙(3채널)이 S7에서 찾은 걸음 → key → (닿음, 떨어짐)."""
    st = pd.read_parquet(C.TABLES_DIR / 'steps.parquet')
    st = st[(st['dataset_id'] == 2) & (st['ch_config'] == '3ch')]
    return {(str(s), str(d)): (g['t_on_ms'].to_numpy() / 1000.0, g['t_off_ms'].to_numpy() / 1000.0)
            for (s, d), g in st.groupby(['session_id', 'side'])}
