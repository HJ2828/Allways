"""날짜별 CSV(앱·/dev/ble에서 받은 raw CSV) → ours(gait/ours.py)가 읽는 frames 형식.

날짜별 CSV 열: ts_ms(UTC ms), participant, side(left/right), seq, fmt, h_adc, m1_adc, m5_adc,
  ax_g·ay_g·az_g(g), gx_dps·gy_dps·gz_dps(dps), r_h·r_m1·r_m5(Ω), source, dashboard_version

변환 규칙
  센서   m1_adc → p1_inner(①), m5_adc → p2_outer(②), h_adc → p3_heel(③)   (순서 ①②③ = 앞발 안쪽·바깥쪽·뒤꿈치)
  발     left → L, right → R
  시간   t_ms = ts_ms − (그 발의 첫 ts_ms). 기본은 발마다 따로(origin='foot'),
         보정 구간처럼 두 발의 시각이 이어져야 하면 origin='common'(두 발 중 가장 이른 값 기준)
  IMU    ours는 int16 원시값을 읽어 ACC_LSB_PER_G(2048)·GYRO_LSB_PER_DPS(16.4)로 나눕니다.
         날짜별 CSV는 이미 물리 단위(g, dps)이므로 같은 상수를 곱해 '원시값'으로 되돌려 넣습니다.
         ours.py·config.py는 고치지 않습니다. (반올림 오차 0.01 LSB 이하)
  저항   r_divider = "r_m1/r_m5/r_h" (①②③ 순서). 이 값이 있으면 ours가 config의 출발값(3300/4700/2200) 대신 씁니다.
  label  빈 값 (모델이 동작을 예측)
  구간   --from / --to: 한국 시각 HH:MM:SS (날짜는 파일 첫 줄의 한국 날짜, --date로 바꿈)
압력 열(h_adc, m1_adc, m5_adc)이 비어 있는 클립 CSV는 거부합니다.
"""
from __future__ import annotations

import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd

ACC_LSB_PER_G = 2048.0       # gait/config.py 와 같은 값 (파일 시작에서 import하지 않고, 아래 check로 맞는지 확인)
GYRO_LSB_PER_DPS = 16.4
KST = timezone(timedelta(hours=9))

NEED = ['ts_ms', 'side', 'h_adc', 'm1_adc', 'm5_adc', 'ax_g', 'ay_g', 'az_g', 'gx_dps', 'gy_dps', 'gz_dps',
        'r_h', 'r_m1', 'r_m5']
PRESSURE = ['h_adc', 'm1_adc', 'm5_adc']


class DailyCsvError(ValueError):
    pass


def read_daily(path) -> pd.DataFrame:
    df = pd.read_csv(path, encoding='utf-8-sig', low_memory=False)
    df.columns = [str(c).strip().lower() for c in df.columns]
    miss = [c for c in NEED if c not in df.columns]
    if miss:
        raise DailyCsvError(f'{Path(path).name}: 날짜별 CSV에 없는 열: {", ".join(miss)}')
    df['ts_ms'] = pd.to_numeric(df['ts_ms'], errors='coerce')
    df = df.dropna(subset=['ts_ms']).copy()
    df['ts_ms'] = df['ts_ms'].astype('int64')
    df['side'] = df['side'].astype(str).str.strip().str.lower()
    return df


def kst_range(df: pd.DataFrame, t_from: str | None, t_to: str | None, date: str | None = None):
    """한국 시각 HH:MM:SS 구간 → UTC ms (양끝 포함). 날짜가 없으면 파일 첫 줄의 한국 날짜."""
    if not (t_from or t_to):
        return None, None
    day = date or datetime.fromtimestamp(int(df['ts_ms'].iloc[0]) / 1000, KST).strftime('%Y-%m-%d')

    def ms(hms: str | None, end: bool):
        if not hms:
            return None
        t = datetime.strptime(f'{day} {hms}', '%Y-%m-%d %H:%M:%S').replace(tzinfo=KST)
        return int(t.timestamp() * 1000) + (999 if end else 0)    # 끝 초는 그 초 끝까지 포함

    return ms(t_from, False), ms(t_to, True)


def adapt(df: pd.DataFrame, t_from_ms: int | None = None, t_to_ms: int | None = None,
          origin: str = 'foot', source_name: str = '') -> pd.DataFrame:
    # origin='common'일 때 시각 0은 구간 시작(t_from_ms), 구간을 안 주면 두 발 중 가장 이른 ts_ms
    """날짜별 CSV 표 → ours frames 표. 구간 밖은 버립니다."""
    if t_from_ms is not None:
        df = df[df['ts_ms'] >= t_from_ms]
    if t_to_ms is not None:
        df = df[df['ts_ms'] <= t_to_ms]
    df = df[df['side'].isin(['left', 'right'])]
    if df.empty:
        raise DailyCsvError(f'{source_name}: 고른 구간에 left/right 샘플이 없습니다.')
    for c in PRESSURE:
        num = pd.to_numeric(df[c], errors='coerce')
        if num.notna().sum() == 0:
            raise DailyCsvError(f'{source_name}: 압력 열 {c}이(가) 비어 있습니다. 압력 없는 클립 CSV는 쓸 수 없습니다.')
    num = lambda c: pd.to_numeric(df[c], errors='coerce')                   # noqa: E731
    common0 = int(t_from_ms) if t_from_ms is not None else int(df['ts_ms'].min())
    out = pd.DataFrame({'side': np.where(df['side'] == 'left', 'L', 'R')}, index=df.index)
    t0 = df.groupby('side')['ts_ms'].transform('min') if origin == 'foot' else common0
    out['t_ms'] = (df['ts_ms'] - t0).astype('int64')
    out['p1_inner'], out['p2_outer'], out['p3_heel'] = num('m1_adc'), num('m5_adc'), num('h_adc')
    for k, c in zip(('acc_x', 'acc_y', 'acc_z'), ('ax_g', 'ay_g', 'az_g')):
        out[k] = (num(c) * ACC_LSB_PER_G).round(2)
    for k, c in zip(('gyro_x', 'gyro_y', 'gyro_z'), ('gx_dps', 'gy_dps', 'gz_dps')):
        out[k] = (num(c) * GYRO_LSB_PER_DPS).round(2)
    out['label'] = ''
    out['participant'] = str(df['participant'].dropna().iloc[0]) if 'participant' in df.columns and df['participant'].notna().any() else ''
    # ①②③ 순서 = m1, m5, h (같은 열의 중앙값, 정수 Ω)
    r = [int(round(float(pd.to_numeric(df[c], errors='coerce').median()))) for c in ('r_m1', 'r_m5', 'r_h')]
    out['r_divider'] = '/'.join(str(v) for v in r)
    for k in ('source', 'dashboard_version'):
        if k in df.columns:
            out[k] = df[k].values
    return out.reset_index(drop=True)


def _check_constants():
    """config.py와 같은 LSB 상수를 쓰는지 확인 (다르면 변환이 틀어지므로 멈춤)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from gait import config as C
    if C.ACC_LSB_PER_G != ACC_LSB_PER_G or C.GYRO_LSB_PER_DPS != GYRO_LSB_PER_DPS:
        raise SystemExit('gait/config.py의 IMU 상수가 이 어댑터와 다릅니다. 두 곳을 같이 확인하세요.')


def convert(src, dst=None, t_from=None, t_to=None, date=None, origin='foot') -> pd.DataFrame:
    _check_constants()
    df = read_daily(src)
    a, b = kst_range(df, t_from, t_to, date)
    out = adapt(df, a, b, origin, Path(src).name)
    if dst:
        Path(dst).parent.mkdir(parents=True, exist_ok=True)
        out.to_csv(dst, index=False, encoding='utf-8')
    return out


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('src', type=Path)
    p.add_argument('dst', type=Path)
    p.add_argument('--from', dest='t_from', help='한국 시각 HH:MM:SS')
    p.add_argument('--to', dest='t_to', help='한국 시각 HH:MM:SS')
    p.add_argument('--date', help='YYYY-MM-DD (기본: 파일 첫 줄의 한국 날짜)')
    p.add_argument('--origin', choices=['foot', 'common'], default='foot')
    a = p.parse_args(argv)
    try:
        out = convert(a.src, a.dst, a.t_from, a.t_to, a.date, a.origin)
    except DailyCsvError as e:
        raise SystemExit(f'거부: {e}')
    print(f'{a.dst}: {len(out)}행 (L {int((out.side == "L").sum())}, R {int((out.side == "R").sum())}), '
          f'r_divider={out.r_divider.iloc[0]}')


if __name__ == '__main__':
    main()
