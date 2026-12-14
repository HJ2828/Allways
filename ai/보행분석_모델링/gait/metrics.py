"""과제 A 평가 지표와 사람 단위 부트스트랩.

주 지표: 데이터셋 균형 macro PR-AUC
  데이터셋마다, 그 데이터셋에 양성·음성이 모두 있는 클래스의 AP를 평균하고, 다시 데이터셋끼리 평균.
  윈도우가 많은 데이터셋(HuGaDB)이 점수를 끌고 가지 않게 하려는 것입니다.
보조: macro-F1, ECE(보정), Brier, 계단 재현율.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, f1_score, recall_score

from . import config as C


def pr_auc_dsbal(y: np.ndarray, P: np.ndarray, datasets: np.ndarray) -> tuple[float, dict[str, float]]:
    per_ds = {}
    for d in np.unique(datasets):
        s = datasets == d
        aps = []
        for c in range(P.shape[1]):
            pos = y[s] == c
            if pos.any() and (~pos).any():
                aps.append(average_precision_score(pos, P[s, c]))
        if aps:
            per_ds[str(d)] = float(np.mean(aps))
    return (float(np.mean(list(per_ds.values()))) if per_ds else float('nan')), per_ds


def ece(y: np.ndarray, P: np.ndarray, bins: int = C.ECE_BINS) -> float:
    conf, correct = P.max(1), (P.argmax(1) == y)
    edges = np.linspace(0, 1, bins + 1)
    e = 0.0
    for lo, hi in zip(edges[:-1], edges[1:]):
        s = (conf > lo) & (conf <= hi)
        if s.any():
            e += s.mean() * abs(correct[s].mean() - conf[s].mean())
    return float(e)


def brier(y: np.ndarray, P: np.ndarray) -> float:
    onehot = np.eye(P.shape[1])[y]
    return float(((P - onehot) ** 2).sum(1).mean())


def stairs_recall(y: np.ndarray, pred: np.ndarray, classes: list[str]) -> float:
    ids = [classes.index(c) for c in C.STAIRS_CLASSES if c in classes and (y == classes.index(c)).any()]
    if not ids:
        return float('nan')
    return float(np.mean([(pred[y == c] == c).mean() for c in ids]))


def evaluate_a(y: np.ndarray, P: np.ndarray, datasets: np.ndarray, classes: list[str]) -> dict:
    pred = P.argmax(1)
    primary, per_ds = pr_auc_dsbal(y, P, datasets)
    present = np.unique(y)
    out = dict(pr_auc_dsbal=primary,
               macro_f1=float(f1_score(y, pred, labels=present, average='macro', zero_division=0)),
               ece=ece(y, P), brier=brier(y, P), stairs_recall=stairs_recall(y, pred, classes))
    for d, v in per_ds.items():
        out[f'ap_{d}'] = v
    rec = recall_score(y, pred, labels=present, average=None, zero_division=0)
    for c, r in zip(present, rec):
        out[f'recall_{classes[c]}'] = float(r)
    return out


# ---------------------------------------------------------------- 사람 단위 부트스트랩
def subject_bootstrap_indices(meta: pd.DataFrame, reps: int, seed: int = C.SEED) -> list[np.ndarray]:
    """데이터셋마다 사람을 복원 추출해 윈도우 인덱스를 모음. 같은 목록을 후보 전부에 써서 짝지은 비교를 합니다."""
    rng = np.random.default_rng(seed)
    groups = {d: [np.flatnonzero((meta['dataset'] == d).to_numpy() & (meta['subject_id'] == s).to_numpy())
                  for s in sorted(g['subject_id'].unique())]
              for d, g in meta.groupby('dataset')}
    out = []
    for _ in range(reps):
        parts = []
        for subs in groups.values():
            pick = rng.integers(0, len(subs), len(subs))
            parts.extend(subs[i] for i in pick)
        out.append(np.concatenate(parts))
    return out


def ci(values: np.ndarray, alpha: float = 0.05) -> tuple[float, float]:
    v = np.asarray(values, dtype=float)
    v = v[np.isfinite(v)]
    if v.size == 0:
        return float('nan'), float('nan')
    return float(np.quantile(v, alpha / 2)), float(np.quantile(v, 1 - alpha / 2))
