"""딥러닝 후보(1D-CNN, CNN-BiLSTM, TCN): 공용 인코더 + 과제 헤드 구조, 배치 생성, 학습.

Keras 3 API만 써서 TensorFlow·PyTorch·JAX 어느 백엔드에서도 같은 코드가 돕니다.
인코더를 'encoder'라는 이름의 하위 모델로 두어, 나중에 사전학습(M2)·미세조정(M6)에서 그대로 꺼내 씁니다.
"""
from __future__ import annotations

import math
import time

import numpy as np

from .backend import setup_backend

setup_backend()
import keras  # noqa: E402
from keras import layers  # noqa: E402

from . import config as C  # noqa: E402
from . import imbalance  # noqa: E402
from .data import Augmenter  # noqa: E402


# ---------------------------------------------------------------- 모델
def _inputs():
    x_in = keras.Input((C.WINDOW_N, C.N_FEATURES), name='x')
    m_in = keras.Input((C.N_FEATURES,), name='mask')
    return x_in, m_in


def build_encoder(name: str, hp: dict) -> keras.Model:
    """(x[200, 9], mask[9]) → 임베딩. 마스크를 시간축으로 펼쳐 붙여, 0이 '값 0'인지 '채널 없음'인지 구분하게 합니다."""
    x_in, m_in = _inputs()
    h = layers.Concatenate()([x_in, layers.RepeatVector(C.WINDOW_N)(m_in)])
    if name == 'cnn1d':
        b = hp['base']
        for mult, k in ((1, 7), (2, 5), (4, 3)):
            for _ in range(2):
                h = layers.Conv1D(b * mult, k, padding='same', use_bias=False)(h)
                h = layers.BatchNormalization()(h)
                h = layers.ReLU()(h)
            h = layers.MaxPooling1D(2)(h)
        z = layers.GlobalAveragePooling1D()(h)
    elif name == 'cnn_bilstm':
        b = hp['base']
        for mult, k in ((1, 7), (2, 5)):
            h = layers.Conv1D(b * mult, k, padding='same', use_bias=False)(h)
            h = layers.BatchNormalization()(h)
            h = layers.ReLU()(h)
            h = layers.MaxPooling1D(2)(h)
        h = layers.Bidirectional(layers.LSTM(hp['units'], return_sequences=True))(h)
        z = layers.GlobalAveragePooling1D()(h)
    elif name == 'tcn':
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
        z = layers.GlobalAveragePooling1D()(h)
    else:
        raise ValueError(name)
    return keras.Model({'x': x_in, 'mask': m_in}, z, name='encoder')


def build_classifier(name: str, hp: dict, n_classes: int) -> keras.Model:
    x_in, m_in = _inputs()
    z = build_encoder(name, hp)({'x': x_in, 'mask': m_in})
    z = layers.Dropout(hp.get('dropout', 0.3))(z)
    z = layers.Dense(64, activation='relu')(z)
    out = layers.Dense(n_classes, activation='softmax', name='head_a')(z)
    return keras.Model({'x': x_in, 'mask': m_in}, out, name=f'task_a_{name}')


# ---------------------------------------------------------------- 배치
class WindowBatches(keras.utils.PyDataset):
    """윈도우 배치. balanced=True면 배치마다 클래스를 고르게 뽑고, augmenter가 있으면 train 증강을 적용."""

    def __init__(self, X, M, y, datasets, n_classes, batch=C.DEEP_BATCH, sample_w=None,
                 balanced=False, augmenter: Augmenter | None = None, shuffle=True, seed=C.SEED, **kw):
        super().__init__(**kw)
        self.X, self.M, self.y, self.ds = X, M, y, np.asarray(datasets)
        self.K, self.batch, self.w = n_classes, batch, sample_w
        self.balanced, self.aug, self.shuffle = balanced, augmenter, shuffle
        self.rng = np.random.default_rng(seed)
        self.by_class = [np.flatnonzero(y == c) for c in np.unique(y)]
        self.on_epoch_end()

    def __len__(self):
        return math.ceil(len(self.order) / self.batch)

    def on_epoch_end(self):
        n = len(self.y)
        if self.balanced:
            per = math.ceil(n / len(self.by_class))
            self.order = self.rng.permutation(np.concatenate(
                [self.rng.choice(ix, per, replace=True) for ix in self.by_class]))
        elif self.shuffle:
            self.order = self.rng.permutation(n)
        else:
            self.order = np.arange(n)

    def __getitem__(self, i):
        idx = self.order[i * self.batch:(i + 1) * self.batch]
        x, m = self.X[idx], self.M[idx]
        if self.aug is not None:
            x, m = self.aug(x, m, self.ds[idx])
        inputs = {'x': x.astype(np.float32), 'mask': m.astype(np.float32)}
        yb = np.eye(self.K, dtype=np.float32)[self.y[idx]]
        if self.w is not None:
            return inputs, yb, self.w[idx]
        return inputs, yb


# ---------------------------------------------------------------- 학습·예측
def _loss(imb: str):
    if imb == 'focal':
        return keras.losses.CategoricalFocalCrossentropy(alpha=0.25, gamma=2.0)
    return keras.losses.CategoricalCrossentropy()


def fit_deep(name: str, hp: dict, imb: str, train: dict, n_classes: int, stats: dict,
             early_stop: dict | None = None, epochs: int = C.DEEP_MAX_EPOCHS,
             seed: int = C.SEED, verbose: int = 0):
    """train/early_stop: dict(X, M, y, datasets). early_stop이 있으면 그 손실로 조기 종료, 없으면 epochs만큼 학습."""
    keras.utils.set_random_seed(seed)
    model = build_classifier(name, hp, n_classes)
    model.compile(optimizer=keras.optimizers.Adam(C.DEEP_LR), loss=_loss(imb))
    sw = imbalance.sample_weights(imb, train['y'], train['datasets'])
    tr = WindowBatches(train['X'], train['M'], train['y'], train['datasets'], n_classes, sample_w=sw,
                       balanced=(imb == 'balanced_batch'), augmenter=Augmenter(stats, seed=seed), seed=seed)
    kw, cbs = {}, []
    if early_stop is not None:
        kw['validation_data'] = WindowBatches(early_stop['X'], early_stop['M'], early_stop['y'],
                                              early_stop['datasets'], n_classes, shuffle=False)
        cbs.append(keras.callbacks.EarlyStopping(monitor='val_loss', patience=C.DEEP_PATIENCE,
                                                 restore_best_weights=True))
    t0 = time.perf_counter()
    hist = model.fit(tr, epochs=epochs, callbacks=cbs, verbose=verbose, **kw)
    fit_s = time.perf_counter() - t0
    vl = hist.history.get('val_loss')
    best_epoch = int(np.argmin(vl) + 1) if vl else epochs
    return model, dict(best_epoch=best_epoch, fit_s=fit_s, n_params=int(model.count_params()))


def predict_deep(model: keras.Model, X: np.ndarray, M: np.ndarray, batch: int = 512) -> np.ndarray:
    return np.asarray(model.predict({'x': X.astype(np.float32), 'mask': M.astype(np.float32)},
                                    batch_size=batch, verbose=0), dtype=np.float64)
