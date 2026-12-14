"""저장된 모델(model_artifacts)을 우리 인솔 구간에 적용: 과제 A 동작 인식, 과제 B 닿음 확률.

모델은 공개 데이터로만 학습되어 있습니다(M6 미세조정 전). 그래서 우리 데이터의 물리 단위 신호를
'그 채널을 학습할 때 쓴 데이터셋'의 정규화 통계로 z-score 해서 넣습니다.
  압력·가속도 → Insole-GAITRite(IG) 통계, 자이로 → HuGaDB 통계 (IG에는 자이로가 없음)
과제 B 모델은 IG로만 학습되어 자이로를 본 적이 없으므로 자이로 입력을 0(결측)으로 둡니다.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from . import config as C
from .data import load_norm_stats
from .ours import Segment, gravity_rotation


# ---------------------------------------------------------------- 저장된 모델 찾기
def latest_artifact(task: str) -> dict | None:
    """registry.csv(본 학습)에서 가장 최근 것, 없으면 registry_quick.csv(빠른 점검). quick 여부를 함께 돌려줌."""
    for name in ('registry.csv', 'registry_quick.csv'):
        p = C.ARTIFACTS_DIR / name
        if not p.exists():
            continue
        r = pd.read_csv(p, encoding='utf-8-sig')
        r = r[r['task'] == task].sort_values('created_at')
        for row in r.iloc[::-1].itertuples():
            path = C.PROJECT_DIR / str(row.path).replace('\\', '/')
            if path.exists():
                return dict(path=path, model=row.model, quick=str(row.quick).lower() == 'true',
                            created_at=row.created_at, registry=name)
    return None


def ours_stats() -> tuple[np.ndarray, np.ndarray]:
    """우리 데이터 z-score용 (평균[9], 표준편차[9]): 압력·가속도는 IG, 자이로는 HuGaDB."""
    st = load_norm_stats()
    mean, std = st['insole_gaitrite'][0].copy(), st['insole_gaitrite'][1].copy()
    mean[C.GYRO_IDX], std[C.GYRO_IDX] = st['hugadb'][0][C.GYRO_IDX], st['hugadb'][1][C.GYRO_IDX]
    return mean, std


def ig_gravity() -> np.ndarray:
    """IG train의 가속도 평균 방향 (모델이 본 중력 방향)."""
    return load_norm_stats()['insole_gaitrite'][0][C.ACC_IDX].astype(np.float64)


def model_input(seg: Segment, R: np.ndarray, mean: np.ndarray, std: np.ndarray,
                keep: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """구간 → (z-score 입력[n, 9], 관측 마스크[9]). keep = 이 모델에 넣을 채널."""
    phys = np.column_stack([seg.P, seg.acc @ R.T, seg.gyro @ R.T])
    M = keep & np.isfinite(phys).any(0)
    X = (phys - mean) / std
    X[~np.isfinite(X)] = 0.0
    X[:, ~M] = 0.0
    return X.astype(np.float32), M


def rotations(segs: list[Segment]) -> dict:
    """발마다 하나의 회전 (발마다 보드 방향이 다를 수 있음). ALIGN_GRAVITY = False면 단위 행렬."""
    ref = ig_gravity()
    out = {}
    for side in ('L', 'R'):
        acc = [s.acc for s in segs if s.side == side]
        out[side] = gravity_rotation(np.concatenate(acc), ref) if (acc and C.ALIGN_GRAVITY) else np.eye(3)
    return out


# ---------------------------------------------------------------- 과제 A: 동작 인식
_VIEWS = {'all': np.ones(9, bool),
          'ig': np.isin(np.arange(9), C.P_IDX + C.ACC_IDX),
          'hugadb': np.isin(np.arange(9), C.ACC_IDX + C.GYRO_IDX)}


class ActivityModel:
    """과제 A 최종 모델 + 후처리(온도 보정·클래스 오프셋)를 불러와 샘플마다 동작 확률을 냅니다."""

    def __init__(self, art: dict, view: str = C.A_VIEW):
        d = Path(art['path'])
        self.art, self.view = art, view
        meta = json.loads((d / 'metadata.json').read_text(encoding='utf-8'))
        post = json.loads((d / 'postprocess.json').read_text(encoding='utf-8'))
        self.name = meta['selection']['model']
        self.classes = post['classes']
        self.T, self.bias = post['temperature'], post['bias']
        if (d / 'model.joblib').exists():
            import joblib
            self.model, self.deep = joblib.load(d / 'model.joblib'), False
        else:
            from .backend import setup_backend
            setup_backend()
            import keras
            self.model, self.deep = keras.models.load_model(d / 'model.keras'), True
        self.mean, self.std = ours_stats()

    def predict(self, seg: Segment, R: np.ndarray) -> np.ndarray | None:
        """샘플마다 클래스 확률[n, K]. 2초보다 짧은 구간은 None."""
        from . import postprocess as post
        n, W = len(seg.t), C.WINDOW_N
        if n < W:
            return None
        X, M = model_input(seg, R, self.mean, self.std, _VIEWS[self.view])
        starts = list(range(0, n - W + 1, C.A_INFER_STRIDE))
        if starts[-1] != n - W:
            starts.append(n - W)
        Xw = np.stack([X[s:s + W] for s in starts])
        Mw = np.repeat(M[None], len(starts), 0)
        if self.deep:
            from .deep import predict_deep
            P = predict_deep(self.model, Xw, Mw)
        else:
            from .classic import predict_classic
            from .features import window_features
            F = window_features(Xw, Mw, np.array(['ours'] * len(starts)), {'ours': (self.mean, self.std)})[0]
            P = predict_classic(self.model, F, len(self.classes))
        P = post.apply(P, self.T, self.bias)
        acc, cnt = np.zeros((n, len(self.classes))), np.zeros(n)
        for s, p in zip(starts, P):
            acc[s:s + W] += p
            cnt[s:s + W] += 1
        return acc / cnt[:, None]

    def label(self, seg: Segment, R: np.ndarray) -> np.ndarray:
        P = self.predict(seg, R)
        if P is None:
            return np.full(len(seg.t), '', dtype=object)
        return np.array(self.classes, dtype=object)[P.argmax(1)]


# ---------------------------------------------------------------- 과제 B: 닿음 확률
class ContactModel:
    """과제 B 시퀀스 모델. 입력은 IG와 같은 구성(압력 + 가속도, 자이로 0)."""

    def __init__(self, art: dict):
        from .backend import setup_backend
        setup_backend()
        import keras
        d = Path(art['path'])
        self.art = art
        meta = json.loads((d / 'metadata.json').read_text(encoding='utf-8'))
        self.thr = meta['selection'].get('thresholds', {})
        self.model = keras.models.load_model(d / 'model.keras')
        st = load_norm_stats()['insole_gaitrite']
        self.mean, self.std = st[0], np.where(st[1] > 0, st[1], 1.0)
        self.keep = _VIEWS['ig']

    def contacts(self, segs: list[Segment], rot: dict) -> dict:
        """구간 key → (닿음 시각, 떨어짐 시각)."""
        from .deep_seq import predict_seqs
        from .events import probs_to_events

        class _S:                                     # predict_seqs가 쓰는 속성만
            def __init__(self, seg, X):
                self.t, self.X, self.key = seg.t, X, seg.key

        objs = [_S(s, model_input(s, rot[s.side], self.mean, self.std, self.keep)[0]) for s in segs]
        P = predict_seqs(self.model, objs)
        kw = dict(on_thr=self.thr.get('on', C.B_ON_THR), off_thr=self.thr.get('off', C.B_OFF_THR),
                  min_stance=self.thr.get('min_stance', C.B_MIN_STANCE_S),
                  min_swing=self.thr.get('min_swing', C.B_MIN_SWING_S))
        return {s.key: probs_to_events(P[s.key], s.t, **kw) for s in segs}
