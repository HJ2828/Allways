"""M0 데이터 로더: 윈도우 읽기, 라벨 정리, 사람 단위 fold, 증강 (numpy만 사용)."""
from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

from . import config as C

_PARKINSON = re.compile(r'^D4_[A-Za-z]{2}Pt')


def load_windows(dataset: str) -> tuple[pd.DataFrame, np.ndarray]:
    """windows_<dataset>.parquet → (메타 DataFrame, X[N, 200, 9] float32)."""
    t = pq.read_table(C.WINDOWS_DIR / f'windows_{dataset}.parquet')
    feats = t.column('features').combine_chunks()
    X = (feats.flatten().flatten().to_numpy(zero_copy_only=False)
         .astype(np.float32).reshape(-1, C.WINDOW_N, C.N_FEATURES))
    meta = t.drop_columns(['features']).to_pandas()
    for col in ('dataset', 'subject_id', 'session_id', 'side', 'split', 'label', 'label_src'):
        meta[col] = meta[col].astype(str)
    return meta, X


def mask_from_bits(bits: np.ndarray) -> np.ndarray:
    """feature_mask(uint16) → [N, 9] bool. i번째 비트 = FEATURES[i] 관측 여부."""
    bits = np.asarray(bits, dtype=np.int64)
    return ((bits[:, None] >> np.arange(C.N_FEATURES)) & 1).astype(bool)


def load_norm_stats() -> dict[str, tuple[np.ndarray, np.ndarray]]:
    """S11 정규화 통계 (데이터셋별 train 평균·표준편차, 물리 단위)."""
    s = pd.read_parquet(C.WINDOWS_DIR / 'normalization_stats.parquet')
    out = {}
    for d, g in s.groupby('dataset'):
        g = g.set_index('feature').loc[C.FEATURES]
        out[str(d)] = (g['mean'].to_numpy(np.float32), g['std'].to_numpy(np.float32))
    return out


def is_parkinson(subject_id: pd.Series) -> pd.Series:
    return subject_id.str.match(_PARKINSON)


@dataclass
class TaskData:
    X: np.ndarray            # [N, 200, 9] z-score, 결측 채널은 0
    M: np.ndarray            # [N, 9] 관측 채널 마스크
    y: np.ndarray            # [N] 클래스 번호
    meta: pd.DataFrame       # dataset, subject_id, split, label ...
    classes: list[str]

    def subset(self, idx) -> 'TaskData':
        idx = np.asarray(idx)
        return TaskData(self.X[idx], self.M[idx], self.y[idx],
                        self.meta.iloc[idx].reset_index(drop=True), self.classes)

    def split(self, name: str) -> 'TaskData':
        return self.subset(np.flatnonzero(self.meta['split'].to_numpy() == name))

    def __len__(self):
        return len(self.y)


def a_datasets() -> list[str]:
    return list(C.A_DATASETS) + (['gaitpdb'] if C.USE_GAITPDB_FLATWALK else [])


def a_classes() -> list[str]:
    return list(C.A_CLASSES) + (['other'] if C.OTHER_POLICY == 'reject' else [])


def build_task_a(splits=('train', 'val', 'test')) -> TaskData:
    """과제 A 데이터: 라벨 있는 윈도우만, 라벨 병합·other 정책·gaitpdb 옵션 적용."""
    classes = a_classes()
    metas, Xs = [], []
    for d in a_datasets():
        meta, X = load_windows(d)
        lab = meta['label'].replace(C.LABEL_MERGE)
        keep = lab.isin(classes) & meta['split'].isin(splits)
        if d == 'gaitpdb' and C.GAITPDB_EXCLUDE_PATIENTS:
            keep &= ~is_parkinson(meta['subject_id'])
        keep = keep.to_numpy()
        metas.append(meta.loc[keep].assign(label=lab[keep]).reset_index(drop=True))
        Xs.append(X[keep])
        del X
    meta = pd.concat(metas, ignore_index=True)
    X = np.concatenate(Xs)
    y = meta['label'].map({c: i for i, c in enumerate(classes)}).to_numpy(np.int64)
    M = mask_from_bits(meta['feature_mask'].to_numpy())
    return TaskData(X, M, y, meta, classes)


def subject_folds(meta: pd.DataFrame, k: int, seed: int = C.SEED) -> list[tuple[np.ndarray, np.ndarray]]:
    """사람 단위 k-fold. 데이터셋마다 사람을 섞어 돌아가며 배정해 fold마다 데이터셋이 고르게 들어갑니다."""
    rng = np.random.default_rng(seed)
    fold_of = {}
    for _, g in meta.groupby('dataset'):
        subs = np.array(sorted(g['subject_id'].unique()))
        rng.shuffle(subs)
        for i, s in enumerate(subs):
            fold_of[s] = i % k
    f = meta['subject_id'].map(fold_of).to_numpy()
    return [(np.flatnonzero(f != i), np.flatnonzero(f == i)) for i in range(k)]


# ---------------------------------------------------------------- 증강 (train 전용)
def _rotation_matrices(n: int, max_deg: float, rng: np.random.Generator) -> np.ndarray:
    axis = rng.normal(size=(n, 3))
    axis /= np.linalg.norm(axis, axis=1, keepdims=True)
    ang = np.deg2rad(rng.uniform(-max_deg, max_deg, size=n))
    K = np.zeros((n, 3, 3))
    K[:, 0, 1], K[:, 0, 2], K[:, 1, 2] = -axis[:, 2], axis[:, 1], -axis[:, 0]
    K[:, 1, 0], K[:, 2, 0], K[:, 2, 1] = axis[:, 2], -axis[:, 1], axis[:, 0]
    s, c = np.sin(ang)[:, None, None], np.cos(ang)[:, None, None]
    return np.eye(3)[None] + s * K + (1 - c) * (K @ K)          # 로드리게스 공식


class Augmenter:
    """IMU 무작위 회전, 진폭 변화, 시간 늘이기, 모달리티 가림."""

    def __init__(self, stats: dict, cfg: dict = C.AUG, seed: int = C.SEED):
        self.stats, self.cfg = stats, cfg
        self.rng = np.random.default_rng(seed)

    def __call__(self, x: np.ndarray, m: np.ndarray, datasets: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        x, m = x.copy(), m.copy()
        n, rng, cfg = len(x), self.rng, self.cfg
        mean = np.stack([self.stats[d][0] for d in datasets])        # [B, 9]
        std = np.stack([self.stats[d][1] for d in datasets])

        # 1) 압력·IMU가 둘 다 있으면 일정 확률로 한쪽을 가림 → 채널이 빠진 데이터셋과 같은 상황을 학습
        has_p, has_a = m[:, C.P_IDX].any(1), m[:, C.ACC_IDX].any(1)
        r = rng.random(n)
        both = has_p & has_a
        drop_p = both & (r < cfg['modality_drop_p'] / 2)
        drop_imu = both & (r >= cfg['modality_drop_p'] / 2) & (r < cfg['modality_drop_p'])
        x[drop_p, :, 0:3] = 0.0
        m[drop_p, 0:3] = False
        x[drop_imu, :, 3:9] = 0.0
        m[drop_imu, 3:9] = False

        # 2) IMU 회전: 물리 단위로 되돌려 회전한 뒤 다시 z-score
        R = _rotation_matrices(n, cfg['rotate_max_deg'], rng).astype(np.float32)
        for idx in (C.ACC_IDX, C.GYRO_IDX):
            ok = m[:, idx].all(1)
            if not ok.any():
                continue
            mu, sd = mean[ok][:, None, idx], std[ok][:, None, idx]
            phys = x[ok][:, :, idx] * sd + mu
            phys = np.einsum('bij,btj->bti', R[ok], phys)
            x[np.ix_(np.flatnonzero(ok), np.arange(C.WINDOW_N), idx)] = (phys - mu) / sd

        # 3) 채널 묶음별 진폭 변화
        for idx in (C.P_IDX, C.ACC_IDX, C.GYRO_IDX):
            f = rng.uniform(1 - cfg['scale_range'], 1 + cfg['scale_range'], size=(n, 1, 1)).astype(np.float32)
            x[:, :, idx] *= f

        # 4) 시간 늘이기·줄이기 (가운데 기준, 선형 보간)
        T = C.WINDOW_N
        c = (T - 1) / 2
        for b in range(n):
            f = rng.uniform(1 - cfg['stretch_range'], 1 + cfg['stretch_range'])
            src = np.clip((np.arange(T) - c) * f + c, 0, T - 1)
            i0 = np.minimum(np.floor(src).astype(int), T - 2)
            w = (src - i0)[:, None].astype(np.float32)
            x[b] = x[b, i0] * (1 - w) + x[b, i0 + 1] * w

        x *= m[:, None, :]          # 가린·없는 채널은 0 유지
        return x, m
