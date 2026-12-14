"""M1 과제 A(동작 인식) 모델 비교·선정 — 후보 모델 × 불균형 처리 × 하이퍼파라미터 그리드.

절차 (test는 이 스크립트에서 읽지 않습니다)
  1) --stage cv  : train 안에서 사람 단위 k-fold. 조합마다 CV 점수를 cv_results.csv에 한 줄씩 추가
                   (중간에 멈춰도 다시 실행하면 끝난 조합은 건너뜀)
  2) --stage val : (모델, 불균형 처리)마다 CV 최고 하이퍼파라미터로 train 전체 학습 → val 평가
                   → 게이트 통과 후보 중 val 주 지표 1위와 동률(차이의 CI가 0 포함 + 점수 차이 ≤ TIE_MARGIN)이면
                     추론 비용 → 단순성 순으로 고름 → selection.json
예)
  python m1_task_a_select.py --stage all --quick          # 2분 안팎 점검용 (results/task_a_quick)
  python m1_task_a_select.py --stage cv --models logreg,rf,lgbm
  python m1_task_a_select.py --stage val
"""
from __future__ import annotations

import argparse
import json
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from gait import config as C
from gait.candidates import fit_candidate, is_deep, predict_candidate
from gait.data import build_task_a, load_norm_stats, subject_folds
from gait.features import window_features
from gait.imbalance import applicable
from gait.metrics import ci, evaluate_a, pr_auc_dsbal, subject_bootstrap_indices


def parse():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--stage', choices=['cv', 'val', 'all'], default='all')
    p.add_argument('--models', default=','.join(C.A_GRID))
    p.add_argument('--imbalance', default=','.join(C.IMBALANCE_METHODS))
    p.add_argument('--quick', action='store_true', help='fold 2개, epoch 3, 하이퍼파라미터 첫 값만')
    p.add_argument('--first-hp', action='store_true', help='하이퍼파라미터 첫 값만 (--quick 없이 일부만 돌릴 때)')
    p.add_argument('--folds', type=int)
    p.add_argument('--epochs', type=int, help='딥러닝 최대 epoch')
    p.add_argument('--reps', type=int, help='부트스트랩 반복 수')
    p.add_argument('--verbose', type=int, default=0)
    a = p.parse_args()
    a.models = [m for m in a.models.split(',') if m]
    a.imbalance = [m for m in a.imbalance.split(',') if m]
    q = C.QUICK if a.quick else {}
    a.folds = a.folds or q.get('folds', C.CV_FOLDS)
    a.epochs = a.epochs or q.get('epochs', C.DEEP_MAX_EPOCHS)
    a.reps = a.reps or q.get('reps', C.BOOTSTRAP_REPS)
    a.grid_first_only = q.get('grid_first_only', False) or a.first_hp
    a.out = C.RESULTS_DIR / ('task_a_quick' if a.quick else 'task_a')
    a.out.mkdir(parents=True, exist_ok=True)
    return a


def hp_key(hp: dict) -> str:
    return json.dumps(hp, sort_keys=True)


# ---------------------------------------------------------------- 1) CV
def stage_cv(a, train, stats, F_train):
    path = a.out / 'cv_results.csv'
    done = set()
    if path.exists():
        old = pd.read_csv(path)
        done = set(zip(old['model'], old['imbalance'], old['hp']))
    folds = subject_folds(train.meta, a.folds)
    ds = train.meta['dataset'].to_numpy()
    for name in a.models:
        grid = C.A_GRID[name][:1] if a.grid_first_only else C.A_GRID[name]
        for hp in grid:
            for imb in a.imbalance:
                if not applicable(imb, name) or (name, imb, hp_key(hp)) in done:
                    continue
                t0 = time.perf_counter()
                rows, best_epochs = [], []
                for fi, (tr, va) in enumerate(folds):
                    trd, vad = train.subset(tr), train.subset(va)
                    if is_deep(name):       # 조기 종료는 학습 fold 안의 다른 사람으로 → 평가 fold는 건드리지 않음
                        itr, iva = subject_folds(trd.meta, 5, seed=C.SEED + fi)[0]
                        model, info = fit_candidate(name, hp, imb, trd.subset(itr), stats,
                                                    early_stop=trd.subset(iva), epochs=a.epochs,
                                                    seed=C.SEED + fi, verbose=a.verbose)
                        best_epochs.append(info['best_epoch'])
                        P, _ = predict_candidate(name, model, vad, stats)
                    else:
                        model, info = fit_candidate(name, hp, imb, trd, stats, F_train=F_train[tr], seed=C.SEED + fi)
                        P, _ = predict_candidate(name, model, vad, stats, F=F_train[va])
                    rows.append(evaluate_a(vad.y, P, ds[va], train.classes))
                R = pd.DataFrame(rows)
                row = dict(model=name, imbalance=imb, hp=hp_key(hp), folds=a.folds,
                           cv_pr_auc=R['pr_auc_dsbal'].mean(), cv_pr_auc_sd=R['pr_auc_dsbal'].std(),
                           cv_macro_f1=R['macro_f1'].mean(), cv_ece=R['ece'].mean(), cv_brier=R['brier'].mean(),
                           cv_stairs_recall=R['stairs_recall'].mean(),
                           best_epoch_median=int(np.median(best_epochs)) if best_epochs else 0,
                           elapsed_s=round(time.perf_counter() - t0, 1),
                           finished_at=datetime.now().isoformat(timespec='seconds'))
                pd.DataFrame([row]).to_csv(path, mode='a', header=not path.exists(), index=False, encoding='utf-8-sig')
                print(f"[cv] {name:10s} {imb:20s} {hp_key(hp):55s} PR-AUC {row['cv_pr_auc']:.3f}"
                      f"±{row['cv_pr_auc_sd']:.3f}  macro-F1 {row['cv_macro_f1']:.3f}  {row['elapsed_s']:.0f}s", flush=True)


# ---------------------------------------------------------------- 2) val 선정
def channel_test(name, model, val, stats) -> dict:
    """IG val에서 압력만 / IMU만 남겼을 때의 AP. 한쪽 채널에만 기대는지 확인하는 진단값."""
    s = (val.meta['dataset'] == 'insole_gaitrite').to_numpy()
    if not s.any():
        return {}
    sub = val.subset(np.flatnonzero(s))
    out = {}
    for tag, keep in (('full', slice(0, 9)), ('pressure_only', slice(0, 3)), ('imu_only', slice(3, 9))):
        M = np.zeros_like(sub.M)
        M[:, keep] = sub.M[:, keep]
        X = sub.X * M[:, None, :]
        P, _ = predict_candidate(name, model, sub, stats, X=X, M=M)
        out[f'ig_ap_{tag}'] = pr_auc_dsbal(sub.y, P, sub.meta['dataset'].to_numpy())[0]
    return out


def stage_val(a, train, val, stats, F_train):
    cv = pd.read_csv(a.out / 'cv_results.csv')
    cv = cv[cv['model'].isin(a.models) & cv['imbalance'].isin(a.imbalance)]
    if cv.empty:
        raise SystemExit('cv_results.csv에 해당 후보가 없습니다. 먼저 --stage cv를 실행하세요.')
    best = cv.sort_values('cv_pr_auc', ascending=False).groupby(['model', 'imbalance'], sort=False).head(1)
    pred_dir = a.out / 'val_preds'
    pred_dir.mkdir(exist_ok=True)
    ds_val = val.meta['dataset'].to_numpy()
    rows, probs = [], {}
    for r in best.itertuples():
        hp = json.loads(r.hp)
        epochs = max(1, int(r.best_epoch_median)) if is_deep(r.model) else 0
        model, info = fit_candidate(r.model, hp, r.imbalance, train, stats, F_train=F_train,
                                    epochs=epochs, verbose=a.verbose)
        P, ms = predict_candidate(r.model, model, val, stats)
        cid = f'{r.model}__{r.imbalance}'
        probs[cid] = P
        np.savez_compressed(pred_dir / f'{cid}.npz', P=P, y=val.y)
        m = evaluate_a(val.y, P, ds_val, val.classes)
        rows.append(dict(cid=cid, model=r.model, imbalance=r.imbalance, hp=r.hp, epochs=epochs,
                         cv_pr_auc=r.cv_pr_auc, val_pr_auc=m.pop('pr_auc_dsbal'), **m,
                         infer_ms=ms, n_params=info['n_params'], **channel_test(r.model, model, val, stats)))
        print(f"[val] {cid:32s} PR-AUC {rows[-1]['val_pr_auc']:.3f}  macro-F1 {rows[-1]['macro_f1']:.3f}  "
              f"계단 재현율 {rows[-1]['stairs_recall']:.2f}", flush=True)
    V = pd.DataFrame(rows)

    # 사람 단위 부트스트랩 (모든 후보에 같은 재표본 → 짝지은 차이)
    boots_idx = subject_bootstrap_indices(val.meta, a.reps)
    boots = {cid: np.array([pr_auc_dsbal(val.y[ix], P[ix], ds_val[ix])[0] for ix in boots_idx])
             for cid, P in probs.items()}
    V['ci_lo'], V['ci_hi'] = zip(*[ci(boots[c]) for c in V['cid']])

    # 게이트: 계단 재현율 하한, 딥러닝은 LightGBM보다 높아야 함
    lgbm_best = V.loc[V['model'] == 'lgbm', 'val_pr_auc'].max() if (V['model'] == 'lgbm').any() else -np.inf
    V['gate_stairs'] = V['stairs_recall'].fillna(0) >= C.STAIRS_RECALL_FLOOR
    V['gate_beats_lgbm'] = [(not is_deep(m)) or (v >= lgbm_best) for m, v in zip(V['model'], V['val_pr_auc'])]
    V['passes'] = V['gate_stairs'] & V['gate_beats_lgbm']
    pool = V[V['passes']] if V['passes'].any() else V
    note = '' if V['passes'].any() else '게이트를 통과한 후보가 없어 전체 후보에서 골랐습니다. 결과를 그대로 쓰지 마세요.'
    top = pool.loc[pool['val_pr_auc'].idxmax(), 'cid']
    V['diff_vs_top_lo'], V['diff_vs_top_hi'] = zip(*[ci(boots[top] - boots[c]) for c in V['cid']])
    top_score = pool['val_pr_auc'].max()
    V['tied_with_top'] = (V['cid'].isin(pool['cid']) & (V['diff_vs_top_lo'] <= 0)
                          & (top_score - V['val_pr_auc'] <= C.TIE_MARGIN))
    tied = V[V['tied_with_top']].copy()
    tied['k_cost'] = np.floor(np.log2(tied['infer_ms'].clip(lower=1e-3)))
    tied['k_simple'] = tied['model'].map({m: i for i, m in enumerate(C.SIMPLICITY_ORDER)})
    chosen = tied.sort_values(['k_cost', 'k_simple', 'val_pr_auc'],
                              ascending=[True, True, False]).iloc[0]
    V['chosen'] = V['cid'] == chosen['cid']
    V.sort_values('val_pr_auc', ascending=False).to_csv(a.out / 'val_results.csv', index=False, encoding='utf-8-sig')

    sel = dict(task='A', model=chosen['model'], imbalance=chosen['imbalance'], hp=json.loads(chosen['hp']),
               epochs=int(chosen['epochs']), classes=val.classes, val_pr_auc=float(chosen['val_pr_auc']),
               val_ci=[float(chosen['ci_lo']), float(chosen['ci_hi'])], top_by_score=top,
               tied_candidates=list(tied['cid']), note=note, quick=a.quick,
               datasets=sorted(set(train.meta['dataset'])), label_policy=dict(
                   merge=C.LABEL_MERGE, other=C.OTHER_POLICY, gaitpdb=C.USE_GAITPDB_FLATWALK),
               created_at=datetime.now().isoformat(timespec='seconds'))
    (a.out / 'selection.json').write_text(json.dumps(sel, ensure_ascii=False, indent=2), encoding='utf-8')
    write_report(a, V, sel)
    print(f"\n선정: {chosen['cid']}  hp={chosen['hp']}  val PR-AUC {chosen['val_pr_auc']:.3f} "
          f"[{chosen['ci_lo']:.3f}, {chosen['ci_hi']:.3f}]  (점수 1위: {top}, 동률 {len(tied)}개)")
    if note:
        print('주의:', note)


def write_report(a, V: pd.DataFrame, sel: dict):
    cols = ['cid', 'val_pr_auc', 'ci_lo', 'ci_hi', 'macro_f1', 'stairs_recall', 'infer_ms',
            'gate_stairs', 'gate_beats_lgbm', 'tied_with_top', 'chosen']
    T = V.sort_values('val_pr_auc', ascending=False)[cols].copy()
    for c in ['val_pr_auc', 'ci_lo', 'ci_hi', 'macro_f1', 'stairs_recall']:
        T[c] = T[c].map(lambda v: '' if pd.isna(v) else f'{v:.3f}')
    T['infer_ms'] = T['infer_ms'].map(lambda v: f'{v:.2f}')
    lines = ['# M1 과제 A 선정 결과', '',
             f"- 선정: **{sel['model']} + {sel['imbalance']}**, hp `{json.dumps(sel['hp'])}`",
             f"- val 데이터셋 균형 macro PR-AUC {sel['val_pr_auc']:.3f}, 95% CI [{sel['val_ci'][0]:.3f}, {sel['val_ci'][1]:.3f}] (사람 단위 부트스트랩 {a.reps}회)",
             f"- 점수 1위: {sel['top_by_score']}, 1위와 동률인 후보: {', '.join(sel['tied_candidates'])}",
             f'- 선정 규칙: 게이트(계단 재현율 ≥ {C.STAIRS_RECALL_FLOOR:.2f}, 딥러닝은 LightGBM 이상) 통과 → '
             f'val 1위와 차이의 CI가 0을 포함하고 점수 차이 ≤ {C.TIE_MARGIN}이면 동률 → '
             '추론 비용 → 단순성',
             '' if not sel['note'] else f"- **주의: {sel['note']}**", '',
             '| ' + ' | '.join(cols) + ' |', '|' + '---|' * len(cols)]
    lines += ['| ' + ' | '.join(str(v) for v in r) + ' |' for r in T.itertuples(index=False)]
    lines += ['', 'ig_ap_* 열(val_results.csv): IG val에서 압력만 / IMU만 남겼을 때의 AP. 한쪽이 크게 떨어지면 그 채널에 기대는 모델입니다.']
    (a.out / 'report.md').write_text('\n'.join(lines), encoding='utf-8')


def main():
    a = parse()
    t0 = time.perf_counter()
    data = build_task_a(splits=('train', 'val'))
    train, val = data.split('train'), data.split('val')
    stats = load_norm_stats()
    print(f"과제 A  train {len(train):,}  val {len(val):,}  클래스 {data.classes}")
    print(pd.crosstab(data.meta['label'], [data.meta['dataset'], data.meta['split']]).to_string(), '\n')
    F_train = window_features(train.X, train.M, train.meta['dataset'].to_numpy(), stats)[0] \
        if any(not is_deep(m) for m in a.models) else None
    if a.stage in ('cv', 'all'):
        stage_cv(a, train, stats, F_train)
    if a.stage in ('val', 'all'):
        stage_val(a, train, val, stats, F_train)
    print(f'\n끝 ({(time.perf_counter() - t0) / 60:.1f}분). 결과: {a.out}')


if __name__ == '__main__':
    main()
