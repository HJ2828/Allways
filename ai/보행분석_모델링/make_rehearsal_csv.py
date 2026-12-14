"""시연 리허설용 CSV 만들기 — 시제품이 없을 때 ours_run.py를 미리 돌려 보기 위한 '모사' 데이터.

공개 데이터 Insole-GAITRite(IG) 한 사람의 걷기 시행을 우리 대시보드 frames CSV 형식(100 Hz, ADC 원시값,
int16 IMU, side·t_ms·label·출처 열)으로 바꿉니다. source 열은 '모사'입니다. 실제 사용자 데이터가 아닙니다.
  - 압력: IG 정규화 압력 → 가정한 전도도(발 듦 0.5 µS, 두 발로 섬 G1 µS) → v3.1 분압 회로의 ADC 값
  - 가속도: IG 값(우리 int16 눈금으로 이미 변환됨). 자이로: IG에 없어 빈 열
  - 시행 사이에는 2초 끊김(돌아서는 시간)을 둡니다.
함께 만드는 보정 CSV: 발 들기 3초(라벨 없음) + 두 발로 서기 3초(label = standing).

기본 인물 D2_P12는 IG val 분할에서 B 모델이 두 발 모두 GAITRite 닿음을 찾은 사람입니다.
(D2_P20 오른발은 발을 들어도 압력이 내려가지 않아 모델·규칙 모두 걸음을 잘못 나눕니다. 경고 확인용으로 쓸 수 있음)

예)
  python make_rehearsal_csv.py --subject D2_P12 --out rehearsal
  → rehearsal/calib.csv, rehearsal/walk_NP.csv(보통), walk_SP.csv(느리게로 가정), walk_FP.csv(빠르게로 가정)
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

from gait import config as C

G0_US = 0.5
G1_US = np.array([60.0, 50.0, 80.0])          # 두 발로 섰을 때의 전도도 (가정값)


def adc_from_norm(p: np.ndarray, r_div: np.ndarray) -> np.ndarray:
    g = np.clip(G0_US + p * (G1_US - G0_US), 0, None) * 1e-6
    v = C.ADC_VREF * g * r_div / (1 + g * r_div)
    return np.clip(np.round(v / C.ADC_VREF * C.ADC_MAX), 0, C.ADC_MAX)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--subject', default='D2_P12', help='IG 사람 ID (val 분할 권장: test는 건드리지 않음)')
    ap.add_argument('--out', type=Path, default=Path('rehearsal'))
    ap.add_argument('--user', default='REHEARSAL01')
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    r_div = np.array(C.R_DIVIDER_DEFAULT)
    prov = dict(r_divider='/'.join(f'{v:.0f}' for v in r_div), source='모사(IG 공개 데이터)', participant=a.user,
                fw_version='rehearsal', dashboard_version='rehearsal')
    cols = ['session_id', 'side', 't_ms', 'p_norm1', 'p_norm2', 'p_norm3', 'acc_x', 'acc_y', 'acc_z', 'label', 'label_src']
    fr = pd.read_parquet(C.FRAMES_DIR / 'frames_insole_gaitrite.parquet', columns=cols + ['subject_id'],
                         filters=[('subject_id', '==', a.subject)])
    if fr.empty:
        raise SystemExit(f'{a.subject}: IG에 없는 사람입니다.')
    for c in ('session_id', 'side', 'label', 'label_src'):
        fr[c] = fr[c].astype(str)
    rng = np.random.default_rng(C.SEED)
    for cond in ('NP', 'SP', 'FP'):
        sess = sorted(fr.loc[fr['label_src'] == cond, 'session_id'].unique(), key=lambda s: int(s.rsplit('_', 1)[1]))
        rows, t_off = [], 0.0
        for sid in sess:
            for side in ('L', 'R'):
                g = fr[(fr['session_id'] == sid) & (fr['side'] == side)].sort_values('t_ms')
                t = g['t_ms'].to_numpy() / 1000.0
                grid = np.arange(t[0], t[-1], 0.01)
                d = {}
                for k in ('p_norm1', 'p_norm2', 'p_norm3', 'acc_x', 'acc_y', 'acc_z'):
                    x = g[k].to_numpy(np.float64)
                    ok = np.isfinite(x)
                    d[k] = np.interp(grid, t[ok], x[ok]) if ok.sum() >= 2 else np.zeros(len(grid))
                adc = adc_from_norm(np.column_stack([d['p_norm1'], d['p_norm2'], d['p_norm3']]), r_div)
                rows.append(pd.DataFrame(dict(
                    side=side, t_ms=np.round((grid - t[0] + t_off) * 1000).astype(int),
                    p1_inner=adc[:, 0].astype(int), p2_outer=adc[:, 1].astype(int), p3_heel=adc[:, 2].astype(int),
                    acc_x=np.round(d['acc_x']).astype(int), acc_y=np.round(d['acc_y']).astype(int),
                    acc_z=np.round(d['acc_z']).astype(int), gyro_x='', gyro_y='', gyro_z='',
                    label=g['label'].iloc[0], **prov)))
            dur = max(r['t_ms'].max() for r in rows[-2:]) / 1000.0 - t_off
            t_off += dur + 2.0                                  # 시행 사이 2초 끊김
        out = pd.concat(rows, ignore_index=True)
        out.insert(1, 'seq', (out['t_ms'] // 20).astype(int))
        out.insert(2, 'sample_idx', out.groupby('side').cumcount())
        out.to_csv(a.out / f'walk_{cond}.csv', index=False, encoding='utf-8-sig')
        print(f"walk_{cond}.csv  시행 {len(sess)}개, {len(out):,}줄")
    # 보정 녹화: 발 들기 3초 + 두 발로 서기 3초
    rows = []
    for side in ('L', 'R'):
        t = np.arange(0, 6.0, 0.01)
        p = np.where(t < 3.0, 0.0, 1.0)[:, None] + rng.normal(0, 0.02, (len(t), 3))
        adc = adc_from_norm(p, r_div)
        rows.append(pd.DataFrame(dict(side=side, t_ms=np.round(t * 1000).astype(int),
                                      p1_inner=adc[:, 0].astype(int), p2_outer=adc[:, 1].astype(int),
                                      p3_heel=adc[:, 2].astype(int), acc_x=0, acc_y=0, acc_z=2048,
                                      gyro_x='', gyro_y='', gyro_z='',
                                      label=np.where(t < 3.0, '', 'standing'), **prov)))
    pd.concat(rows, ignore_index=True).to_csv(a.out / 'calib.csv', index=False, encoding='utf-8-sig')
    print('calib.csv  발 들기 3초 + 두 발로 서기 3초')


if __name__ == '__main__':
    main()
