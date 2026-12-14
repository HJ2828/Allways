# M1 과제 A 선정 결과

- 선정: **rf + none**, hp `{"max_depth": null, "min_samples_leaf": 1, "n_estimators": 400}`
- val 데이터셋 균형 macro PR-AUC 0.923, 95% CI [0.875, 0.953] (사람 단위 부트스트랩 500회)
- 점수 1위: rf__none, 1위와 동률인 후보: rf__none
- 선정 규칙: 게이트(계단 재현율 ≥ 0.60, 딥러닝은 LightGBM 이상) 통과 → val 1위와 차이의 CI가 0을 포함하고 점수 차이 ≤ 0.02이면 동률 → 온도 보정 후 ECE(ece_cal) → 추론 비용 → 단순성


| cid | val_pr_auc | ci_lo | ci_hi | macro_f1 | ece | ece_cal | stairs_recall | infer_ms | gate_stairs | gate_beats_lgbm | tied_with_top | chosen |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rf__none | 0.923 | 0.875 | 0.953 | 0.837 | 0.032 | 0.031 | 0.824 | 0.12 | True | True | True | True |
| lgbm__none | 0.915 | 0.871 | 0.942 | 0.812 | 0.122 | 0.057 | 0.810 | 0.13 | True | True | False | False |
| tcn__none | 0.904 | 0.875 | 0.930 | 0.846 | 0.047 | 0.042 | 0.931 | 0.22 | True | False | False | False |
| logreg__none | 0.882 | 0.842 | 0.907 | 0.807 | 0.019 | 0.042 | 0.821 | 0.10 | True | True | False | False |
| cnn_bilstm__none | 0.847 | 0.798 | 0.897 | 0.831 | 0.038 | 0.036 | 0.928 | 0.11 | True | False | False | False |
| cnn1d__none | 0.839 | 0.772 | 0.906 | 0.791 | 0.057 | 0.036 | 0.927 | 0.10 | True | False | False | False |

ig_ap_* 열(val_results.csv): IG val에서 압력만 / IMU만 남겼을 때의 AP. 한쪽이 크게 떨어지면 그 채널에 기대는 모델입니다.