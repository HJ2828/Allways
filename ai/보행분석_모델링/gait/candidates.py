"""후보 모델을 같은 방식으로 학습·예측하는 얇은 층. 딥러닝 후보가 없으면 keras를 불러오지 않습니다."""
from __future__ import annotations

import time

import numpy as np

from . import classic
from . import config as C
from .data import TaskData
from .features import window_features


def is_deep(name: str) -> bool:
    return C.FAMILY[name] == 'deep'


def _arrays(d: TaskData) -> dict:
    return dict(X=d.X, M=d.M, y=d.y, datasets=d.meta['dataset'].to_numpy())


def fit_candidate(name: str, hp: dict, imb: str, train: TaskData, stats: dict, F_train: np.ndarray | None = None,
                  early_stop: TaskData | None = None, epochs: int = C.DEEP_MAX_EPOCHS,
                  seed: int = C.SEED, verbose: int = 0):
    if is_deep(name):
        from . import deep
        return deep.fit_deep(name, hp, imb, _arrays(train), len(train.classes), stats,
                             early_stop=_arrays(early_stop) if early_stop is not None else None,
                             epochs=epochs, seed=seed, verbose=verbose)
    if F_train is None:
        F_train = window_features(train.X, train.M, train.meta['dataset'].to_numpy(), stats)[0]
    return classic.fit_classic(name, hp, imb, F_train, train.y, train.meta['dataset'].to_numpy(), seed)


def predict_candidate(name: str, model, data: TaskData, stats: dict, F: np.ndarray | None = None,
                      X: np.ndarray | None = None, M: np.ndarray | None = None) -> tuple[np.ndarray, float]:
    """확률[N, K]와 윈도우당 추론 시간(ms). X·M을 주면 data의 입력 대신 사용(채널 가림 시험용)."""
    X = data.X if X is None else X
    M = data.M if M is None else M
    t0 = time.perf_counter()
    if is_deep(name):
        from . import deep
        P = deep.predict_deep(model, X, M)
    else:
        if F is None:
            F = window_features(X, M, data.meta['dataset'].to_numpy(), stats)[0]
        P = classic.predict_classic(model, F, len(data.classes))
    ms = (time.perf_counter() - t0) / max(len(X), 1) * 1000
    return P, ms
