"""우리 인솔 CSV(대시보드 frames) → 발별 100 Hz 구간.

입력은 MVP 가이드 v3.1의 frames CSV입니다. 한 줄 = 한 발의 측정값 1개.
  side(L/R), t_ms, p1_inner·p2_outer·p3_heel(ADC 원시값 0~4095), acc_x~z·gyro_x~z(int16), label,
  출처 열(r_divider, participant 등)
대시보드가 정규화값(p1_norm~p3_norm)을 함께 저장했으면 그 값도 쓸 수 있습니다.

처리 순서 (가이드 v3.1과 전처리 S3·S4의 규칙)
  ADC → 전도도(µS) → 2점 정규화(발 듦 = 0, 두 발로 섬 = 1) → 100 Hz 격자 → GAP_S보다 긴 끊김에서 구간을 나눔
압력은 절대 하중(kg, N)이 아니라 그 사람의 '두 발로 선 하중' 대비 상대값입니다.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from . import config as C

SIDES = ('L', 'R')


# ---------------------------------------------------------------- CSV 읽기
def _col(df: pd.DataFrame, names: list[str]) -> str | None:
    for n in names:
        if n in df.columns:
            return n
    return None


def label_codes(df: pd.DataFrame) -> np.ndarray:
    """label 열을 AI 클래스 코드(flat_walk…)로 바꿉니다. 빈 값은 '' (= 라벨 없음, AI 예측을 씀).
    한글 라벨·하이픈 코드(flat-walk)를 모두 받고, 모르는 글자는 'other'."""
    if 'label' not in df.columns:
        return np.full(len(df), '', dtype=object)
    raw = df['label'].fillna('').astype(str).str.strip()
    known = set(C.A_CLASSES) | {'slow_walk', 'shake_drop', 'other'}

    def one(t: str) -> str:
        if not t:
            return ''
        t2 = t.replace('-', '_')
        return t2 if t2 in known else C.LABEL_ALIASES.get(t, 'other')

    return raw.map(one).to_numpy(dtype=object)


def _side(v) -> str:
    s = str(v).strip().upper()
    if s in ('L', 'LEFT', '0', '왼발'):
        return 'L'
    if s in ('R', 'RIGHT', '1', '오른발'):
        return 'R'
    return ''


def read_frames(path) -> tuple[pd.DataFrame, dict]:
    """frames CSV → (발·시각 순으로 정렬한 표, 출처 정보). t_ms가 순번 한 바퀴로 되감기면 이어 붙입니다."""
    path = Path(path)
    df = pd.read_csv(path, encoding='utf-8-sig', low_memory=False)
    df.columns = [str(c).strip().lower() for c in df.columns]
    if 'side' not in df.columns or 't_ms' not in df.columns:
        raise ValueError(f'{path.name}: side, t_ms 열이 필요합니다 (MVP 가이드 v3.1 frames 형식).')
    df['side'] = df['side'].map(_side)
    n_bad_side = int((df['side'] == '').sum())
    df = df[df['side'] != ''].copy()
    df['t_ms'] = pd.to_numeric(df['t_ms'], errors='coerce')
    df = df.dropna(subset=['t_ms'])
    parts = []
    for side, g in df.groupby('side', sort=True):        # 파일 순서를 유지한 채 되감김을 펴고 정렬
        t = g['t_ms'].to_numpy(np.float64)
        jumps = np.r_[0, np.cumsum(np.diff(t) < -C.SEQ_WRAP_MS / 2)]
        parts.append(g.assign(t_s=(t + jumps * C.SEQ_WRAP_MS) / 1000.0).sort_values('t_s', kind='stable'))
    df = pd.concat(parts, ignore_index=True) if parts else df.assign(t_s=[])
    info = dict(file=str(path), rows=int(len(df)), rows_without_side=n_bad_side,
                rows_by_side={s: int((df['side'] == s).sum()) for s in SIDES})
    for k in ('participant', 'r_divider', 'fw_version', 'dashboard_version', 'recorded_at', 'source', 'packet_format'):
        if k in df.columns and df[k].notna().any():
            info[k] = str(df[k].dropna().iloc[0])
    return df, info


def r_divider(info: dict) -> np.ndarray:
    """CSV 출처 열 r_divider('3300/4700/2200') → ①②③ 분압 저항(Ω). 없으면 v3.1 출발값."""
    txt = info.get('r_divider')
    if txt:
        try:
            vals = [float(v) for v in str(txt).replace(',', '/').split('/') if v.strip()]
            if len(vals) >= 3:
                return np.array(vals[:3])
        except ValueError:
            pass
    return np.array(C.R_DIVIDER_DEFAULT, float)


def conductance_us(adc: np.ndarray, r_div: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """ADC(0~4095) → 전도도(µS)와 포화 표시. 가이드 v3.1: V = ADC/4095×3.3, R = R_div×(3.3−V)/V, G = 1/R.
    V = 0이면 G = 0, ADC = 4095면 포화(4094로 계산한 값을 씀)."""
    adc = np.asarray(adc, np.float64)
    sat = adc >= C.ADC_MAX
    v = np.clip(adc, 0, C.ADC_MAX - 1) / C.ADC_MAX * C.ADC_VREF
    g = v / (r_div * (C.ADC_VREF - v)) * 1e6
    g[~np.isfinite(adc)] = np.nan
    return g, sat


def _raw_pressure(df: pd.DataFrame, info: dict):
    """ADC 열이 있으면 (전도도 µS[N, 3], 포화[N, 3]), 없으면 (None, None)."""
    cols = [_col(df, c) for c in C.OURS_RAW_COLS]
    if not all(cols) or not all(df[c].notna().any() for c in cols):
        return None, None
    adc = np.column_stack([pd.to_numeric(df[c], errors='coerce').to_numpy(np.float64) for c in cols])
    return conductance_us(adc, r_divider(info))


# ---------------------------------------------------------------- 2점 보정
@dataclass
class Calibration:
    """발별·채널별 전도도 기준값(µS): zero = 발을 든 상태, one = 두 발로 선 상태."""
    zero: dict
    one: dict
    method: str
    source: str
    created_at: str = field(default_factory=lambda: datetime.now().isoformat(timespec='seconds'))
    warnings: list = field(default_factory=list)

    def save(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.__dict__, ensure_ascii=False, indent=2), encoding='utf-8')

    @classmethod
    def load(cls, path: Path) -> 'Calibration':
        return cls(**json.loads(Path(path).read_text(encoding='utf-8')))

    def apply(self, side: str, G: np.ndarray) -> np.ndarray:
        z, o = np.asarray(self.zero[side], float), np.asarray(self.one[side], float)
        span = o - z
        out = (G - z) / np.where(span > 0, span, np.nan)       # 기준값이 뒤집히면 결측 (S3와 같음)
        return out


def fit_calibration(df: pd.DataFrame, info: dict, mode: str = 'protocol',
                    zero_s: tuple | None = None, one_s: tuple | None = None) -> Calibration:
    """보정 녹화에서 기준값을 구합니다.

    mode='protocol': 가이드 v3.1의 사용 시작 보정(발 들기 3초 + 두 발로 서기 3초)을 녹화한 파일.
        zero = zero_s 구간 중앙값, 없으면 녹화 전체의 5백분위 (전처리 S3의 IG 규칙과 같음)
        one  = one_s 구간 중앙값 → label이 standing인 샘플 중앙값 → 발 전체 합이 위쪽 절반인 샘플 중앙값 순으로 씀
    mode='walk': 보정 녹화가 없을 때 걷기 녹화로 대신. one = 걷기 평균 (전처리 S3의 gaitpdb 대체값).
        이 경우 정규화 압력이 크게 나오는 경향이 있습니다(전처리 설명서: p3 약 1.9배).
    시각(초)은 녹화 시작 기준입니다.
    """
    G_all, _ = _raw_pressure(df, info)
    if G_all is None:
        raise ValueError('보정에는 ADC 원시값 열(p1_inner, p2_outer, p3_heel)이 필요합니다.')
    adc_cols = [_col(df, c) for c in C.OURS_RAW_COLS]
    t_rel = df['t_s'].to_numpy() - df['t_s'].min()
    label = label_codes(df)
    zero, one, warns, how = {}, {}, [], set()
    for side in SIDES:
        s = (df['side'] == side).to_numpy()
        if s.sum() < 10:
            warns.append(f'{side}: 보정 녹화 샘플이 부족합니다 ({int(s.sum())}개).')
            continue
        G, tt, lab = G_all[s], t_rel[s], label[s]
        if zero_s:
            zsel = (tt >= zero_s[0]) & (tt <= zero_s[1])
            z = np.nanmedian(G[zsel], axis=0)
            how.add('zero=구간 중앙값')
        else:
            zsel = np.ones(len(G), bool)
            z = np.nanpercentile(G, 5, axis=0)
            how.add('zero=5백분위')
        if mode == 'walk':
            osel = np.ones(len(G), bool)
            o = np.nanmean(G, axis=0)
            how.add('one=걷기 평균(대체값)')
        elif one_s:
            osel = (tt >= one_s[0]) & (tt <= one_s[1])
            o = np.nanmedian(G[osel], axis=0)
            how.add('one=구간 중앙값')
        elif (lab == 'standing').sum() >= 10:
            osel = lab == 'standing'
            o = np.nanmedian(G[osel], axis=0)
            how.add('one=standing 라벨 중앙값')
        else:
            tot = np.nansum(G, axis=1)
            osel = tot >= np.nanpercentile(tot, 50)
            o = np.nanmedian(G[osel], axis=0)
            how.add('one=위쪽 절반 중앙값')
        zero[side], one[side] = z.tolist(), o.tolist()
        if mode == 'walk':                 # 걷기 평균은 서기 하중이 아니므로 아래 시험 항목은 맞지 않음
            continue
        # 가이드 v3.1 시험 항목: 두 발로 섰을 때 값이 무부하보다 4095의 5% 이상 커야 함
        adc = df.loc[s, adc_cols].apply(pd.to_numeric, errors='coerce').to_numpy(np.float64)
        diff = np.nanmedian(adc[osel], axis=0) - np.nanpercentile(adc[zsel], 5, axis=0)
        for k, name in enumerate(C.SENSORS):
            if not np.isfinite(diff[k]) or diff[k] < C.CAL_STAND_MIN_DIFF * C.ADC_MAX:
                warns.append(f'{side} {C.SENSOR_KO[name]}: 서기와 발 듦의 차이가 작습니다 '
                             f'(ADC {diff[k]:.0f} < {C.CAL_STAND_MIN_DIFF * C.ADC_MAX:.0f}). 센서·배선·저항을 확인하세요.')
    if mode == 'walk':
        warns.append('보정 녹화 없이 걷기 평균으로 1점을 잡았습니다. 정규화 압력이 크게 나올 수 있어 '
                     '같은 방식으로 보정한 세션끼리만 비교하세요.')
    return Calibration(zero, one, f'{mode}: ' + ', '.join(sorted(how)), info.get('file', ''), warnings=warns)


# ---------------------------------------------------------------- 100 Hz 구간
@dataclass
class Segment:
    """한 발의, 끊김 없이 이어진 100 Hz 구간."""
    side: str
    index: int
    t: np.ndarray                 # [n] s (녹화 시각)
    P: np.ndarray                 # [n, 3] 정규화 압력 ①②③ (NaN = 결측)
    acc: np.ndarray               # [n, 3] g
    gyro: np.ndarray              # [n, 3] dps
    adc_sat: np.ndarray           # [n, 3] ADC 포화
    valid: np.ndarray             # [n] 가까운 실측값이 있는 샘플 (짧은 끊김은 False)
    label: np.ndarray             # [n] 대시보드 라벨 ('' = 없음)
    activity: np.ndarray | None = None   # [n] 과제 A 예측 ('' = 없음)

    @property
    def key(self):
        return f'{self.side}{self.index}'


def _pressure_source(df, info, cal):
    """(정규화 압력[N, 3], ADC 포화[N, 3], 설명, 보정값)"""
    G, sat = _raw_pressure(df, info)
    norm_cols = [_col(df, c) for c in C.OURS_NORM_COLS]
    has_norm = all(norm_cols) and all(df[c].notna().any() for c in norm_cols)
    if G is not None and cal is not None:
        P = np.full_like(G, np.nan)
        for side in SIDES:
            s = (df['side'] == side).to_numpy()
            if side in cal.zero:
                P[s] = cal.apply(side, G[s])
        return P, sat, f'ADC → 전도도 → 2점 정규화 ({cal.method})', cal
    if has_norm:
        P = np.column_stack([pd.to_numeric(df[c], errors='coerce').to_numpy(np.float64) for c in norm_cols])
        sat = sat if sat is not None else np.zeros_like(P, bool)
        return P, sat, '대시보드 정규화값(p1_norm~p3_norm)', None
    if G is not None:
        cal = fit_calibration(df, info, mode='walk')
        return _pressure_source(df, info, cal)
    raise ValueError('압력 열이 없습니다: p1_inner·p2_outer·p3_heel(ADC) 또는 p1_norm~p3_norm 중 하나가 필요합니다.')


def _num(df, cols, scale):
    out = np.full((len(df), len(cols)), np.nan)
    raw = np.full((len(df), len(cols)), np.nan)
    for j, c in enumerate(cols):
        if c in df.columns:
            raw[:, j] = pd.to_numeric(df[c], errors='coerce').to_numpy(np.float64)
            out[:, j] = raw[:, j] / scale
    return out, raw


def to_segments(df: pd.DataFrame, info: dict, cal: Calibration | None = None) -> tuple[list[Segment], dict]:
    """정렬된 frames 표 → 발별 100 Hz 구간 목록과 처리 정보."""
    P, sat, how, cal_used = _pressure_source(df, info, cal)
    acc, _ = _num(df, C.OURS_ACC_COLS, C.ACC_LSB_PER_G)
    gyro, _ = _num(df, C.OURS_GYRO_COLS, C.GYRO_LSB_PER_DPS)
    label = label_codes(df)
    segs, notes = [], []
    for side in SIDES:
        s = np.flatnonzero((df['side'] == side).to_numpy())
        if len(s) < 2:
            notes.append(f'{side}: 데이터 없음')
            continue
        t = df['t_s'].to_numpy()[s]
        t, first = np.unique(t, return_index=True)            # 같은 시각이 두 번 오면 앞의 것
        s = s[first]
        dt = float(np.median(np.diff(t))) if len(t) > 1 else 1 / C.FS
        cut = np.flatnonzero(np.diff(t) > C.GAP_S) + 1
        for a, b in zip(np.r_[0, cut], np.r_[cut, len(t)]):
            ta = t[a:b]
            if len(ta) < 2 or ta[-1] - ta[0] < C.MIN_SEGMENT_S:
                continue
            grid = ta[0] + np.arange(int(np.floor((ta[-1] - ta[0]) * C.FS)) + 1) / C.FS
            j = np.clip(np.searchsorted(ta, grid), 1, len(ta) - 1)
            near = np.where(grid - ta[j - 1] <= ta[j] - grid, j - 1, j)
            valid = np.abs(ta[near] - grid) <= 1.5 * max(dt, 1 / C.FS)

            def interp(X):
                out = np.full((len(grid), X.shape[1]), np.nan)
                for k in range(X.shape[1]):
                    x = X[s[a:b], k]
                    ok = np.isfinite(x)
                    if ok.sum() >= 2:
                        out[:, k] = np.interp(grid, ta[ok], x[ok])
                return out

            segs.append(Segment(side, len([g for g in segs if g.side == side]), grid, interp(P), interp(acc),
                                interp(gyro), sat[s[a:b]][near], valid, label[s[a:b]][near]))
        if dt > 1.5 / C.FS:
            notes.append(f'{side}: 측정 간격 중앙값 {dt * 1000:.1f} ms (100 Hz보다 느림, 보간함)')
    pinfo = dict(pressure=how, n_segments=len(segs), notes=notes,
                 seconds={sd: round(sum(len(g.t) for g in segs if g.side == sd) / C.FS, 1) for sd in SIDES},
                 has_gyro=bool(np.isfinite(gyro).any()), has_acc=bool(np.isfinite(acc).any()))
    if cal_used is not None:
        pinfo['calibration'] = dict(method=cal_used.method, source=cal_used.source, warnings=cal_used.warnings)
    return segs, pinfo


# ---------------------------------------------------------------- 모델 입력용 회전
def gravity_rotation(acc: np.ndarray, ref: np.ndarray) -> np.ndarray:
    """가속도 평균 방향 → ref 방향으로 돌리는 최소 회전 행렬(3×3). 가속도가 없으면 단위 행렬."""
    a = np.nanmean(acc, axis=0) if np.isfinite(acc).any() else None
    if a is None or not np.all(np.isfinite(a)) or np.linalg.norm(a) < 1e-6:
        return np.eye(3)
    u, v = a / np.linalg.norm(a), ref / np.linalg.norm(ref)
    w = np.cross(u, v)
    s, c = np.linalg.norm(w), float(np.dot(u, v))
    if s < 1e-9:
        return np.eye(3) if c > 0 else np.diag([1.0, -1.0, -1.0])
    K = np.array([[0, -w[2], w[1]], [w[2], 0, -w[0]], [-w[1], w[0], 0]]) / s
    return np.eye(3) + s * K + (1 - c) * (K @ K)
