"""M1·M4 과제 B(걸음 닿음·떨어짐) — v3.1 규칙 vs 시퀀스 모델 비교·선정, test 1회.

정답: Insole-GAITRite의 GAITRite 걸음 (IG만). 주 지표: ±50 ms 닿음 F1과 떨어짐 F1의 평균.
채택 규칙: val에서 가장 좋은 모델이 규칙보다 높고, 차이의 95% CI(사람 단위 부트스트랩)가 0을 넘을 때만 모델 채택.
           아니면 규칙 유지.
예)
  python m1_task_b_select.py --stage all --quick       # cv + val 점검
  python m1_task_b_select.py --stage all               # cv + val
  python m1_task_b_select.py --stage test              # 선정 결과로 test 1회, 모델이면 model_artifacts에 저장
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import time
from datetime import datetime

import numpy as np
import pandas as pd

from gait import config as C
from gait.events import (build_ig_sequences, event_counts, primary_by_bootstrap, probs_to_events,
                         rule_events, summarize)
from gait.metrics import ci


def parse():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--stage', choices=['cv', 'val', 'test', 'all'], default='all')
    p.add_argument('--models', default=','.join(C.B_GRID))
    p.add_argument('--quick', action='store_true')
    p.add_argument('--folds', type=int)
    p.add_argument('--epochs', type=int)
    p.add_argument('--reps', type=int)
    p.add_argument('--force-test', action='store_true')
    p.add_argument('--verbose', type=int, default=0)
    a = p.parse_args()
    a.models = [m for m in a.models.split(',') if m]
    q = C.QUICK if a.quick else {}
    a.folds = a.folds or q.get('folds', C.CV_FOLDS)
    a.epochs = a.epochs or q.get('epochs', C.B_MAX_EPOCHS)
    a.reps = a.reps or q.get('reps', C.BOOTSTRAP_REPS)
    a.grid_first_only = q.get('grid_first_only', False)
    a.out = C.RESULTS_DIR / ('task_b_quick' if a.quick else 'task_b')
    a.out.mkdir(parents=True, exist_ok=True)
    return a


def subject_folds(seqs, k, seed=C.SEED):
    subs = np.array(sorted({s.subject_id for s in seqs}))
    np.random.default_rng(seed).shuffle(subs)
    fold_of = {s: i % k for i, s in enumerate(subs)}
    return [([s for s in seqs if fold_of[s.subject_id] != i], [s for s in seqs if fold_of[s.subject_id] == i])
            for i in range(k)]


def model_events(model, seqs):
    from gait.deep_seq import predict_seqs
    P = predict_seqs(model, seqs)
    return {s.key: probs_to_events(P[s.key], s.t) for s in seqs}


def subject_draws(seqs, reps, seed=C.SEED):
    n = len({s.subject_id for s in seqs})
    rng = np.random.default_rng(seed)
    return [rng.integers(0, n, n) for _ in range(reps)]


# ---------------------------------------------------------------- cv
def stage_cv(a, train, rule):
    from gait.deep_seq import fit_seq
    path = a.out / 'cv_results.csv'
    done = set()
    if path.exists():
        old = pd.read_csv(path)
        done = set(zip(old['model'], old['hp']))
    folds = subject_folds(train, a.folds)
    todo = [('rule_v31', {})] + [(m, hp) for m in a.models
                                 for hp in (C.B_GRID[m][:1] if a.grid_first_only else C.B_GRID[m])]
    for name, hp in todo:
        key = json.dumps(hp, sort_keys=True)
        if (name, key) in done:
            continue
        t0, rows, best_epochs = time.perf_counter(), [], []
        for fi, (tr, va) in enumerate(folds):
            if name == 'rule_v31':
                ev = rule
            else:
                itr, iva = subject_folds(tr, 5, seed=C.SEED + fi)[0]
                model, info = fit_seq(name, hp, itr, early_stop=iva, epochs=a.epochs, seed=C.SEED + fi, verbose=a.verbose)
                best_epochs.append(info['best_epoch'])
                ev = model_events(model, va)
            rows.append(summarize(event_counts(va, ev)))
        R = pd.DataFrame(rows)
        row = dict(model=name, hp=key, folds=a.folds, cv_primary=R['primary'].mean(), cv_primary_sd=R['primary'].std(),
                   **{f'cv_{c}': R[c].mean() for c in R.columns if c.startswith('f1_')},
                   best_epoch_median=int(np.median(best_epochs)) if best_epochs else 0,
                   elapsed_s=round(time.perf_counter() - t0, 1), finished_at=datetime.now().isoformat(timespec='seconds'))
        pd.DataFrame([row]).to_csv(path, mode='a', header=not path.exists(), index=False, encoding='utf-8-sig')
        print(f"[cv] {name:11s} {key:50s} 주 지표 {row['cv_primary']:.3f}±{row['cv_primary_sd']:.3f}  "
              f"F1 닿음±50 {row['cv_f1_on50']:.3f} 떨어짐±50 {row['cv_f1_off50']:.3f}  {row['elapsed_s']:.0f}s", flush=True)


# ---------------------------------------------------------------- val
def stage_val(a, train, val, rule):
    from gait.deep_seq import fit_seq
    cv = pd.read_csv(a.out / 'cv_results.csv')
    best = cv[cv['model'] != 'rule_v31'].sort_values('cv_primary', ascending=False).groupby('model').head(1)
    best = best[best['model'].isin(a.models)]
    (a.out / 'models').mkdir(exist_ok=True)
    draws = subject_draws(val, a.reps)
    rows, boots = [], {}
    counts = event_counts(val, rule)
    boots['rule_v31'] = primary_by_bootstrap(counts, draws)
    rows.append(dict(model='rule_v31', hp='{}', epochs=0, cv_primary=cv.loc[cv['model'] == 'rule_v31', 'cv_primary'].max(),
                     **summarize(counts)))
    for r in best.itertuples():
        hp = json.loads(r.hp)
        model, info = fit_seq(r.model, hp, train, epochs=max(1, int(r.best_epoch_median)), verbose=a.verbose)
        model.save(a.out / 'models' / f'{r.model}.keras')
        counts = event_counts(val, model_events(model, val))
        boots[r.model] = primary_by_bootstrap(counts, draws)
        rows.append(dict(model=r.model, hp=r.hp, epochs=max(1, int(r.best_epoch_median)), cv_primary=r.cv_primary,
                         n_params=info['n_params'], **summarize(counts)))
    V = pd.DataFrame(rows)
    V['ci_lo'], V['ci_hi'] = zip(*[ci(boots[m]) for m in V['model']])
    V['diff_vs_rule_lo'], V['diff_vs_rule_hi'] = zip(*[ci(boots[m] - boots['rule_v31']) for m in V['model']])
    models = V[V['model'] != 'rule_v31']
    top = models.loc[models['primary'].idxmax()] if not models.empty else None
    adopt = top is not None and top['diff_vs_rule_lo'] > 0
    chosen = top['model'] if adopt else 'rule_v31'
    V['chosen'] = V['model'] == chosen
    V.sort_values('primary', ascending=False).to_csv(a.out / 'val_results.csv', index=False, encoding='utf-8-sig')
    rule_row = V[V['model'] == 'rule_v31'].iloc[0]
    sel = dict(task='B', chosen=chosen, adopted_model=bool(adopt),
               best_model=None if top is None else top['model'],
               best_model_hp=None if top is None else json.loads(top['hp']),
               best_model_epochs=None if top is None else int(top['epochs']),
               val_primary={m: float(v) for m, v in zip(V['model'], V['primary'])},
               diff_vs_rule_ci=None if top is None else [float(top['diff_vs_rule_lo']), float(top['diff_vs_rule_hi'])],
               thresholds=dict(on=C.B_ON_THR, off=C.B_OFF_THR, min_stance=C.B_MIN_STANCE_S, min_swing=C.B_MIN_SWING_S),
               quick=a.quick, created_at=datetime.now().isoformat(timespec='seconds'))
    (a.out / 'selection.json').write_text(json.dumps(sel, ensure_ascii=False, indent=2), encoding='utf-8')
    cols = ['model', 'primary', 'ci_lo', 'ci_hi', 'diff_vs_rule_lo', 'diff_vs_rule_hi', 'f1_on50', 'f1_off50',
            'f1_on150', 'f1_off150', 'recall_on150', 'mae_ms_on50', 'chosen']
    T = V.sort_values('primary', ascending=False)[cols]
    lines = ['# M1 과제 B 선정 결과', '',
             f"- 선정: **{chosen}**" + ('' if adopt else ' (모델이 규칙보다 확실히 낫지 않아 규칙 유지)'),
             f"- 규칙 val 주 지표 {rule_row['primary']:.3f}, ±150 ms 닿음 재현율 {rule_row['recall_on150']:.3f} (S10 검증의 매칭률과 같은 정의)",
             '- 주 지표: ±50 ms 닿음 F1과 떨어짐 F1의 평균. CI는 사람 단위 부트스트랩 %d회' % a.reps, '',
             '| ' + ' | '.join(cols) + ' |', '|' + '---|' * len(cols)]
    lines += ['| ' + ' | '.join(f'{v:.3f}' if isinstance(v, float) else str(v) for v in r) + ' |'
              for r in T.itertuples(index=False)]
    (a.out / 'report.md').write_text('\n'.join(lines), encoding='utf-8')
    print(V[cols].round(3).to_string(index=False))
    print(f'\n선정: {chosen}' + ('' if adopt else '  (규칙 유지)'))


# ---------------------------------------------------------------- test (1회)
def stage_test(a, test, rule):
    sel = json.loads((a.out / 'selection.json').read_text(encoding='utf-8'))
    sel_hash = hashlib.sha1(json.dumps(sel, sort_keys=True).encode()).hexdigest()[:10]
    log_path = a.out / 'test_log.csv'
    log = pd.read_csv(log_path) if log_path.exists() else pd.DataFrame(columns=['selection', 'at', 'forced'])
    if (log['selection'] == sel_hash).any() and not a.force_test:
        raise SystemExit('이 선정으로 이미 test를 봤습니다. 다시 보려면 --force-test (기록이 남습니다).')
    draws = subject_draws(test, a.reps)
    res = {}
    c_rule = event_counts(test, rule)
    res['rule_v31'] = dict(**summarize(c_rule), ci=list(ci(primary_by_bootstrap(c_rule, draws))))
    model = None
    if sel['best_model']:
        import keras
        model = keras.models.load_model(a.out / 'models' / f"{sel['best_model']}.keras")
        c_m = event_counts(test, model_events(model, test))
        res[sel['best_model']] = dict(**summarize(c_m), ci=list(ci(primary_by_bootstrap(c_m, draws))),
                                      diff_vs_rule_ci=list(ci(primary_by_bootstrap(c_m, draws)
                                                              - primary_by_bootstrap(c_rule, draws))))
    pd.concat([log, pd.DataFrame([dict(selection=sel_hash, at=datetime.now().isoformat(timespec='seconds'),
                                       forced=bool(a.force_test))])]).to_csv(log_path, index=False)
    for m, r in res.items():
        print(f"test {m:11s} 주 지표 {r['primary']:.3f} [{r['ci'][0]:.3f}, {r['ci'][1]:.3f}]  "
              f"F1 닿음±50 {r['f1_on50']:.3f} 떨어짐±50 {r['f1_off50']:.3f}  닿음±150 재현율 {r['recall_on150']:.3f}")
    (a.out / 'test_results.json').write_text(json.dumps(dict(selection=sel, results=res), ensure_ascii=False, indent=2,
                                                        default=float), encoding='utf-8')
    if sel['adopted_model'] and model is not None:
        out = C.ARTIFACTS_DIR / 'task_b' / f"{datetime.now():%Y%m%d_%H%M%S}_{sel['best_model']}"
        out.mkdir(parents=True, exist_ok=True)
        shutil.copy(a.out / 'models' / f"{sel['best_model']}.keras", out / 'model.keras')
        (out / 'metadata.json').write_text(json.dumps(dict(task='B', selection=sel, test=res[sel['best_model']],
                                                           norm_dataset=C.B_DATASET), ensure_ascii=False, indent=2,
                                                      default=float), encoding='utf-8')
        reg = C.ARTIFACTS_DIR / 'registry.csv'
        pd.DataFrame([dict(created_at=datetime.now().isoformat(timespec='seconds'), task='B', model=sel['best_model'],
                           imbalance='', path=str(out.relative_to(C.PROJECT_DIR)), val_pr_auc=None,
                           test_pr_auc=None, test_macro_f1=None, quick=bool(sel['quick']))]
                     ).to_csv(reg, mode='a', header=not reg.exists(), index=False, encoding='utf-8-sig')
        print(f'저장: {out}')
    else:
        print('규칙 유지: 저장할 모델이 없습니다.')


def main():
    a = parse()
    t0 = time.perf_counter()
    seqs = build_ig_sequences()
    by = {sp: [s for s in seqs if s.split == sp] for sp in ('train', 'val', 'test')}
    print('과제 B 시퀀스: ' + ', '.join(f'{k} {len(v)}개 (GAITRite 걸음 {sum(len(s.on) for s in v):,})' for k, v in by.items()))
    rule = rule_events()
    if a.stage in ('cv', 'all'):
        stage_cv(a, by['train'], rule)
    if a.stage in ('val', 'all'):
        stage_val(a, by['train'], by['val'], rule)
    if a.stage == 'test':
        stage_test(a, by['test'], rule)
    print(f'\n끝 ({(time.perf_counter() - t0) / 60:.1f}분). 결과: {a.out}')


if __name__ == '__main__':
    main()
