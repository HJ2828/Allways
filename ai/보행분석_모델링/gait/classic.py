"""특징 기반 후보: 로지스틱 회귀, 랜덤 포레스트, LightGBM."""
from __future__ import annotations

import time

import numpy as np
from lightgbm import LGBMClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from . import config as C
from . import imbalance


def build_classic(name: str, hp: dict, seed: int):
    if name == 'logreg':
        return make_pipeline(StandardScaler(), LogisticRegression(C=hp['C'], max_iter=3000))
    if name == 'rf':
        return RandomForestClassifier(**hp, n_jobs=-1, random_state=seed)
    if name == 'lgbm':
        return LGBMClassifier(**hp, subsample=0.8, subsample_freq=1, colsample_bytree=0.8,
                              random_state=seed, n_jobs=-1, verbose=-1)
    raise ValueError(name)


def fit_classic(name: str, hp: dict, imb: str, F: np.ndarray, y: np.ndarray, datasets: np.ndarray,
                seed: int = C.SEED):
    rng = np.random.default_rng(seed)
    idx = imbalance.oversample_indices(y, rng) if imb == 'balanced_batch' else np.arange(len(y))
    w = imbalance.sample_weights(imb, y, datasets)
    model = build_classic(name, hp, seed)
    kw = {}
    if w is not None:
        kw = {'logisticregression__sample_weight': w[idx]} if name == 'logreg' else {'sample_weight': w[idx]}
    t0 = time.perf_counter()
    model.fit(F[idx], y[idx], **kw)
    return model, dict(fit_s=time.perf_counter() - t0, best_epoch=0, n_params=0)


def predict_classic(model, F: np.ndarray, n_classes: int) -> np.ndarray:
    """학습 fold에 없던 클래스가 있어도 열 위치를 전체 클래스 기준으로 맞춤."""
    P = np.zeros((len(F), n_classes))
    P[:, model.classes_] = model.predict_proba(F)
    return P
