"""과제 B 시퀀스 모델: 100 Hz 샘플마다 닿음 확률을 냅니다 (1D-CNN, TCN, CNN-BiLSTM)."""
from __future__ import annotations

import math
import time

import numpy as np

from .backend import setup_backend

setup_backend()
import keras  # noqa: E402
from keras import layers  # noqa: E402

from . import config as C  # noqa: E402
from .events import Seq  # noqa: E402


def build_seq_model(name: str, hp: dict) -> keras.Model:
    x_in = keras.Input((None, C.N_FEATURES), name='x')
    h = x_in
    if name == 'cnn_seq':
        b = hp['base']
        for mult, k in ((1, 7), (2, 5), (2, 5), (1, 3)):
            h = layers.Conv1D(b * mult, k, padding='same', use_bias=False)(h)
            h = layers.BatchNormalization()(h)
            h = layers.ReLU()(h)
            h = layers.SpatialDropout1D(hp['dropout'])(h)
    elif name == 'tcn_seq':
        f, k = hp['filters'], hp['kernel']
        h = layers.Conv1D(f, 1)(h)
        for i in range(hp['depth']):
            r = h
            for _ in range(2):
                h = layers.Conv1D(f, k, padding='same', dilation_rate=2 ** i, use_bias=False)(h)
                h = layers.BatchNormalization()(h)
                h = layers.ReLU()(h)
                h = layers.SpatialDropout1D(hp['dropout'])(h)
            h = layers.ReLU()(layers.Add()([r, h]))
    elif name == 'bilstm_seq':
        h = layers.Conv1D(hp['base'], 7, padding='same', use_bias=False)(h)
        h = layers.BatchNormalization()(h)
        h = layers.ReLU()(h)
        h = layers.Bidirectional(layers.LSTM(hp['units'], return_sequences=True))(h)
        h = layers.Dropout(hp['dropout'])(h)
    else:
        raise ValueError(name)
    out = layers.Conv1D(1, 1, activation='sigmoid', name='contact')(h)
    return keras.Model(x_in, out, name=f'task_b_{name}')


def make_crops(seqs: list[Seq], L: int = C.B_CROP_N, stride: int = C.B_CROP_STRIDE, context_s: float = C.B_CONTEXT_S):
    """정답 구간 ± 문맥에서 길이 L 조각을 잘라 (X, Y, W)로. 짧으면 뒤를 0으로 채우고 가중치 0."""
    Xs, Ys, Ws = [], [], []
    for s in seqs:
        n = len(s.t)
        lo = max(0, int((s.region[0] - context_s - s.t[0]) * C.FS))
        hi = min(n, int((s.region[1] + context_s - s.t[0]) * C.FS) + 1)
        for st in range(lo, max(lo, hi - L) + 1, stride):
            en = min(st + L, n)
            x = np.zeros((L, C.N_FEATURES), np.float32)
            y = np.zeros((L, 1), np.float32)
            w = np.zeros(L, np.float32)
            x[:en - st], y[:en - st, 0], w[:en - st] = s.X[st:en], s.y[st:en], s.w[st:en]
            if w.sum() > 0:
                Xs.append(x)
                Ys.append(y)
                Ws.append(w)
    return np.stack(Xs), np.stack(Ys), np.stack(Ws)


def fit_seq(name: str, hp: dict, train: list[Seq], early_stop: list[Seq] | None = None,
            epochs: int = C.B_MAX_EPOCHS, seed: int = C.SEED, verbose: int = 0):
    keras.utils.set_random_seed(seed)
    model = build_seq_model(name, hp)
    model.compile(optimizer=keras.optimizers.Adam(C.DEEP_LR), loss='binary_crossentropy')
    X, Y, W = make_crops(train)
    kw, cbs = {}, []
    if early_stop:
        kw['validation_data'] = make_crops(early_stop)
        cbs.append(keras.callbacks.EarlyStopping(monitor='val_loss', patience=C.B_PATIENCE, restore_best_weights=True))
    t0 = time.perf_counter()
    hist = model.fit(X, Y, sample_weight=W, batch_size=C.B_BATCH, epochs=epochs, shuffle=True,
                     callbacks=cbs, verbose=verbose, **kw)
    vl = hist.history.get('val_loss')
    return model, dict(best_epoch=int(np.argmin(vl) + 1) if vl else epochs,
                       fit_s=time.perf_counter() - t0, n_params=int(model.count_params()))


def predict_seqs(model: keras.Model, seqs: list[Seq], bucket: int = 256, batch: int = 64) -> dict:
    """시퀀스 전체에 확률을 냄. 길이를 bucket 배수로 맞춰 묶어 예측 (백엔드 재컴파일 횟수를 줄임)."""
    out = {}
    by_len: dict[int, list[Seq]] = {}
    for s in seqs:
        by_len.setdefault(math.ceil(len(s.t) / bucket) * bucket, []).append(s)
    for L, group in by_len.items():
        X = np.zeros((len(group), L, C.N_FEATURES), np.float32)
        for i, s in enumerate(group):
            X[i, :len(s.t)] = s.X
        P = np.asarray(model.predict(X, batch_size=batch, verbose=0))[:, :, 0]
        for i, s in enumerate(group):
            out[s.key] = P[i, :len(s.t)]
    return out
