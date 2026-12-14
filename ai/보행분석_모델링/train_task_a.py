"""M3 과제 A 최종 학습 — M1 선정 결과(selection.json)로 학습 → val로 보정 → test 1회 → model_artifacts 저장.

test는 선정마다 한 번만 봅니다. 같은 선정으로 다시 test를 보려면 --force-test가 필요하고, 그 사실이 test_log.csv에 남습니다.
예)
  python train_task_a.py                       # results/task_a/selection.json 사용
  python train_task_a.py --selection results/task_a_quick/selection.json --no-test
"""
from __future__ import annotations

import argparse
import hashlib
import json
import platform
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from gait import config as C
from gait import postprocess as post
from gait.candidates import fit_candidate, is_deep, predict_candidate
from gait.data import build_task_a, load_norm_stats
from gait.features import window_features
from gait.metrics import ci, evaluate_a, pr_auc_dsbal, subject_bootstrap_indices


def parse():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--selection', type=Path, default=C.RESULTS_DIR / 'task_a' / 'selection.json')
    p.add_argument('--no-test', action='store_true', help='test를 보지 않고 저장만')
    p.add_argument('--force-test', action='store_true', help='이미 test를 본 선정이라도 다시 봄 (기록이 남음)')
    p.add_argument('--verbose', type=int, default=0)
    return p.parse_args()


def evaluate_with_ci(d, P, reps):
    ds = d.meta['dataset'].to_numpy()
    m = evaluate_a(d.y, P, ds, d.classes)
    boots = [pr_auc_dsbal(d.y[ix], P[ix], ds[ix])[0] for ix in subject_bootstrap_indices(d.meta, reps)]
    m['pr_auc_ci'] = list(ci(np.array(boots)))
    return m


def main():
    a = parse()
    sel = json.loads(a.selection.read_text(encoding='utf-8'))
    sel_hash = hashlib.sha1(json.dumps({k: sel[k] for k in ('model', 'imbalance', 'hp', 'epochs', 'created_at')},
                                       sort_keys=True).encode()).hexdigest()[:10]
    name, imb, hp = sel['model'], sel['imbalance'], sel['hp']
    print(f'선정: {name} + {imb}  hp={hp}  epochs={sel["epochs"]}  (selection {sel_hash})')

    data = build_task_a(splits=('train', 'val', 'test'))
    if data.classes != sel['classes']:
        raise SystemExit(f'클래스 구성이 선정 때와 다릅니다: {data.classes} vs {sel["classes"]}. config를 확인하세요.')
    train, val, test = data.split('train'), data.split('val'), data.split('test')
    stats = load_norm_stats()

    # 1) train으로 학습 (딥러닝은 CV에서 정한 epoch 수만큼)
    model, info = fit_candidate(name, hp, imb, train, stats, epochs=max(1, sel['epochs']), verbose=a.verbose)

    # 2) val로 온도 보정 + 클래스별 오프셋
    Pv_raw, _ = predict_candidate(name, model, val, stats)
    T = post.fit_temperature(Pv_raw, val.y)
    bias = post.fit_bias(post.apply(Pv_raw, T), val.y)
    Pv = post.apply(Pv_raw, T, bias)
    reps = C.QUICK['reps'] if sel.get('quick') else C.BOOTSTRAP_REPS
    m_val_raw = evaluate_a(val.y, Pv_raw, val.meta['dataset'].to_numpy(), val.classes)
    m_val = evaluate_with_ci(val, Pv, reps)
    print(f"val  PR-AUC {m_val_raw['pr_auc_dsbal']:.3f} → {m_val['pr_auc_dsbal']:.3f}  "
          f"macro-F1 {m_val_raw['macro_f1']:.3f} → {m_val['macro_f1']:.3f}  ECE {m_val_raw['ece']:.3f} → {m_val['ece']:.3f}  (T={T:.2f})")

    # 3) test 한 번
    quick = bool(sel.get('quick'))
    log_path = C.RESULTS_DIR / ('task_a_quick' if quick else 'task_a') / 'test_log.csv'
    m_test = None
    if not a.no_test:
        log = pd.read_csv(log_path) if log_path.exists() else pd.DataFrame(columns=['selection', 'at', 'forced'])
        if (log['selection'] == sel_hash).any() and not a.force_test:
            raise SystemExit('이 선정으로 이미 test를 봤습니다. 다시 보려면 --force-test (기록이 남습니다).')
        Pt, _ = predict_candidate(name, model, test, stats)
        m_test = evaluate_with_ci(test, post.apply(Pt, T, bias), reps)
        log_path.parent.mkdir(parents=True, exist_ok=True)
        pd.concat([log, pd.DataFrame([dict(selection=sel_hash, at=datetime.now().isoformat(timespec='seconds'),
                                           forced=bool(a.force_test))])]).to_csv(log_path, index=False)
        print(f"test PR-AUC {m_test['pr_auc_dsbal']:.3f} [{m_test['pr_auc_ci'][0]:.3f}, {m_test['pr_auc_ci'][1]:.3f}]  "
              f"macro-F1 {m_test['macro_f1']:.3f}  계단 재현율 {m_test['stairs_recall']:.2f}")

    # 4) 저장
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    out = C.ARTIFACTS_DIR / ('task_a_quick' if quick else 'task_a') / f'{stamp}_{name}_{imb}'
    out.mkdir(parents=True, exist_ok=True)
    if is_deep(name):
        model.save(out / 'model.keras')
        import keras
        backend = keras.backend.backend()
    else:
        joblib.dump(model, out / 'model.joblib')
        backend = 'sklearn/lightgbm'
    feat_names = None if is_deep(name) else window_features(val.X[:1], val.M[:1], val.meta['dataset'].to_numpy()[:1], stats)[1]
    (out / 'postprocess.json').write_text(json.dumps(dict(temperature=T, bias=bias, classes=data.classes),
                                                     ensure_ascii=False, indent=2), encoding='utf-8')
    meta = dict(task='A', selection=sel, selection_hash=sel_hash, fit=info, val_raw=m_val_raw, val=m_val, test=m_test,
                counts={s: int(len(d)) for s, d in (('train', train), ('val', val), ('test', test))},
                window_config=json.loads((C.WINDOWS_DIR / 'window_config.json').read_text(encoding='utf-8')),
                norm_stats={k: dict(mean=v[0].tolist(), std=v[1].tolist()) for k, v in stats.items()},
                feature_names=feat_names, backend=backend, python=platform.python_version(),
                created_at=datetime.now().isoformat(timespec='seconds'))
    (out / 'metadata.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2, default=float), encoding='utf-8')
    reg = C.ARTIFACTS_DIR / ('registry_quick.csv' if quick else 'registry.csv')   # 점검용은 따로 기록
    row = dict(created_at=meta['created_at'], task='A', model=name, imbalance=imb, path=str(out.relative_to(C.PROJECT_DIR)),
               val_pr_auc=m_val['pr_auc_dsbal'], test_pr_auc=(m_test or {}).get('pr_auc_dsbal'),
               test_macro_f1=(m_test or {}).get('macro_f1'), quick=bool(sel.get('quick')))
    pd.DataFrame([row]).to_csv(reg, mode='a', header=not reg.exists(), index=False, encoding='utf-8-sig')
    print(f'저장: {out}')


if __name__ == '__main__':
    main()
