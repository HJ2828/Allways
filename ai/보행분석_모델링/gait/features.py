"""특징 기반 모델(로지스틱 회귀, 랜덤 포레스트, LightGBM)용 윈도우 특징.

z-score 채널 통계 + 물리 단위(압력 합, |a| g, |ω| dps)의 크기·주기 특징.
결측 채널은 0으로 두어, 그 채널에서 나온 특징도 0이 됩니다.
"""
from __future__ import annotations

import numpy as np

from . import config as C

_BANDS = [(0.5, 3.0), (3.0, 8.0), (8.0, 20.0)]   # Hz


def _stats(v: np.ndarray, prefix: str) -> dict[str, np.ndarray]:
    """v: [N, T] → 통계 특징."""
    q10, q50, q90 = np.percentile(v, [10, 50, 90], axis=1)
    d = np.diff(v, axis=1)
    return {f'{prefix}_mean': v.mean(1), f'{prefix}_std': v.std(1), f'{prefix}_min': v.min(1),
            f'{prefix}_max': v.max(1), f'{prefix}_q10': q10, f'{prefix}_q50': q50, f'{prefix}_q90': q90,
            f'{prefix}_absdiff': np.abs(d).mean(1)}


def _spectral(v: np.ndarray, prefix: str) -> dict[str, np.ndarray]:
    v = v - v.mean(1, keepdims=True)
    P = np.abs(np.fft.rfft(v, axis=1)) ** 2
    f = np.fft.rfftfreq(v.shape[1], d=1.0 / C.FS)
    total = P[:, 1:].sum(1) + 1e-9
    out = {f'{prefix}_domfreq': f[1:][P[:, 1:].argmax(1)]}
    for lo, hi in _BANDS:
        sel = (f >= lo) & (f < hi)
        out[f'{prefix}_band{lo:g}_{hi:g}'] = P[:, sel].sum(1) / total
    return out


def _periodicity(v: np.ndarray, prefix: str) -> dict[str, np.ndarray]:
    """자기상관 최대값과 그 지연(0.4–1.6 s): 걸음 주기·규칙성."""
    v = v - v.mean(1, keepdims=True)
    n = v.shape[1]
    F = np.fft.rfft(v, n=2 * n, axis=1)
    ac = np.fft.irfft(F * np.conj(F), axis=1)[:, :n]
    ac /= ac[:, :1] + 1e-9
    lo, hi = int(0.4 * C.FS), int(1.6 * C.FS)
    seg = ac[:, lo:hi]
    return {f'{prefix}_acpeak': seg.max(1), f'{prefix}_aclag_s': (seg.argmax(1) + lo) / C.FS}


def window_features(X: np.ndarray, M: np.ndarray, datasets: np.ndarray, stats: dict) -> tuple[np.ndarray, list[str]]:
    """X[N, 200, 9] → 특징 행렬[N, F]와 특징 이름."""
    feats: dict[str, np.ndarray] = {}
    for j, name in enumerate(C.FEATURES):
        feats.update(_stats(X[:, :, j], name))

    mean = np.stack([stats[d][0] for d in datasets])[:, None, :]
    std = np.stack([stats[d][1] for d in datasets])[:, None, :]
    phys = (X * std + mean) * M[:, None, :]                    # 물리 단위, 결측은 0

    psum = phys[:, :, C.P_IDX].sum(2)                          # 2점 정규화: 채널마다 0 = 발 듦, 1 = 서 있음
    amag = np.linalg.norm(phys[:, :, C.ACC_IDX], axis=2)       # g
    gmag = np.linalg.norm(phys[:, :, C.GYRO_IDX], axis=2)      # dps
    for v, name in ((psum, 'psum'), (amag, 'amag'), (gmag, 'gmag')):
        feats.update(_stats(v, name))
        feats.update(_spectral(v, name))
        feats.update(_periodicity(v, name))
    feats['p_contact_frac'] = (phys[:, :, C.P_IDX].max(2) > 0.15).mean(1)   # v3.1 ON 기준 0.15
    for k, ax in zip(C.ACC_IDX, 'xyz'):                         # 중력 방향(자세) 단서
        feats[f'acc{ax}_g_mean'] = phys[:, :, k].mean(1)

    names = list(feats)
    F = np.column_stack([feats[k] for k in names]).astype(np.float32)
    F[~np.isfinite(F)] = 0.0
    return F, names
