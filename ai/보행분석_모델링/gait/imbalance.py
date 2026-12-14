"""불균형 처리 5종: none, class_weight, class_source_weight, balanced_batch, focal.

- class_weight: 클래스 빈도의 역수 (전체 기준)
- class_source_weight: (데이터셋, 클래스) 빈도의 역수. 데이터셋끼리 총 가중치가 같고, 데이터셋 안에서는 클래스끼리 같음
- balanced_batch: 딥러닝은 배치마다 클래스를 고르게 뽑고, 특징 기반 모델은 소수 클래스를 복원 추출로 늘림
- focal: 딥러닝 전용 (CategoricalFocalCrossentropy)
SMOTE는 시계열 윈도우에 맞지 않아 제외했습니다.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import config as C


def applicable(method: str, model: str) -> bool:
    return not (method == 'focal' and C.FAMILY[model] == 'classic')


def sample_weights(method: str, y: np.ndarray, datasets: np.ndarray) -> np.ndarray | None:
    if method == 'class_weight':
        counts = np.bincount(y)
        w = 1.0 / counts[y]
    elif method == 'class_source_weight':
        key = pd.Series(datasets).astype(str) + '|' + pd.Series(y).astype(str)
        n_dc = key.map(key.value_counts()).to_numpy(float)
        k_d = pd.Series(datasets).map(pd.DataFrame({'d': datasets, 'y': y}).groupby('d')['y'].nunique()).to_numpy(float)
        w = 1.0 / (n_dc * k_d)
    else:
        return None
    return (w / w.mean()).astype(np.float32)


def oversample_indices(y: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """특징 기반 모델용 balanced_batch: 모든 클래스를 최다 클래스 수만큼 복원 추출."""
    n_max = np.bincount(y).max()
    idx = [rng.choice(np.flatnonzero(y == c), n_max, replace=True) for c in np.unique(y)]
    return np.concatenate(idx)
