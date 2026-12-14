"""선정 뒤 val로 맞추는 후처리: 온도 보정(확률 보정) + 클래스별 임계값(로그 확률 오프셋)."""
from __future__ import annotations

import numpy as np
from sklearn.metrics import f1_score


def apply(P: np.ndarray, T: float = 1.0, bias=None) -> np.ndarray:
    z = np.log(np.clip(P, 1e-9, 1.0)) / T
    if bias is not None:
        z = z + np.asarray(bias)[None, :]
    z -= z.max(1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(1, keepdims=True)


def fit_temperature(P: np.ndarray, y: np.ndarray) -> float:
    """음의 로그우도가 가장 작은 온도 T (격자 탐색)."""
    best_T, best_nll = 1.0, np.inf
    for T in np.exp(np.linspace(np.log(0.3), np.log(5.0), 61)):
        Q = apply(P, T)
        nll = -np.log(np.clip(Q[np.arange(len(y)), y], 1e-12, 1)).mean()
        if nll < best_nll:
            best_T, best_nll = float(T), nll
    return best_T


def fit_bias(P: np.ndarray, y: np.ndarray, steps=np.round(np.arange(-1.5, 1.51, 0.1), 2), passes: int = 3) -> list[float]:
    """macro-F1이 커지도록 클래스별 오프셋을 좌표 상승법으로 조정. val에 없는 클래스는 0으로 둠."""
    K = P.shape[1]
    present = np.unique(y)
    b = np.zeros(K)

    def score(bb):
        return f1_score(y, apply(P, 1.0, bb).argmax(1), labels=present, average='macro', zero_division=0)

    best = score(b)
    for _ in range(passes):
        for c in present:
            for s in steps:
                trial = b.copy()
                trial[c] = s
                v = score(trial)
                if v > best + 1e-9:
                    best, b = v, trial
    return b.tolist()
