# 보행 분석 모델링 (과제 A 동작 인식 · 과제 B 걸음 이벤트)

AI 모델링 파이프라인의 보행 분석 트랙 중 **M0 데이터 로더, M1 모델 비교·선정, M3 A 최종 학습, M4 B 선정**을 구현한 코드입니다.
입력은 `../전처리_산출물_전체`(S1–S11 결과)이고, 원본 데이터와 전처리 산출물은 고치지 않습니다.

아직 없는 단계: M2 인코더 사전학습, M5 빼기 실험·학습 곡선, M6 우리 인솔 데이터 미세조정, 낙상 감지 트랙.

시제품 시연에서 우리 인솔 데이터를 바로 분석하는 방법은 **7절**에 있습니다(`ours_run.py`).

## 1. 준비 (한 번만)

1. **Microsoft Visual C++ 재배포 패키지(x64) 최신판 설치 — Windows 필수.**
   이 PC의 런타임은 14.28(2020년)이라 TensorFlow·LightGBM이 로드되지 않습니다(TensorFlow: DLL 초기화 실패, LightGBM: access violation).
   관리자 권한 PowerShell에서 `winget install Microsoft.VCRedist.2015+.x64` 또는 Microsoft 공식 다운로드 페이지에서 설치합니다.
2. 가상환경은 `AI 모델링/.venv`에 이미 있습니다. 새 PC라면:
   ```powershell
   cd "AI 모델링"
   python -m venv .venv
   .\.venv\Scripts\python.exe -m pip install -r 보행분석_모델링\requirements.txt
   ```
3. VS Code에서 `Ctrl+Shift+P` → **Python: Select Interpreter** → `AI 모델링\.venv\Scripts\python.exe`.
   (`.vscode/settings.json`에 기본값으로 넣어 두었습니다.)

Keras 백엔드는 tensorflow → torch → jax 순서로 import 되는 것을 씁니다. 바꾸려면 환경변수 `KERAS_BACKEND`를 지정합니다.
어느 백엔드로 학습해도 저장 형식은 같은 `.keras`입니다. 현재 `.venv`에는 tensorflow와 jax(예비)가 설치돼 있습니다.

## 1-1. 예상 소요 시간 (이 PC, CPU)

빠른 점검(`--quick`)으로 잰 시간에서 늘려 잡은 추정치입니다.
- A 빠른 점검: 약 15분 (CV 10분 + val 5분)
- A 전체 그리드: 약 3–4시간. 대부분 딥러닝 30개 조합 × 5-fold입니다. `--models`로 나눠 돌리거나 `--folds 3`으로 줄일 수 있습니다.
- B 빠른 점검 약 1분, 전체 약 30–40분

## 2. 실행 순서

VS Code **실행 및 디버그(Ctrl+Shift+D)** 목록에 아래 순서대로 들어 있습니다. 터미널이라면 이 폴더에서 실행합니다.

| 순서 | 실행 구성 이름 | 명령 | 하는 일 |
|---|---|---|---|
| 0 | A·M1 빠른 점검 | `python m1_task_a_select.py --stage all --quick` | fold 2개·epoch 3으로 코드가 끝까지 도는지만 확인 (`results/task_a_quick`) |
| 1 | A·M1 그리드 CV | `python m1_task_a_select.py --stage cv` | 후보 6종 × 불균형 처리 5종 × 하이퍼파라미터를 train 안 사람 단위 5-fold로 평가 |
| 2 | A·M1 val 선정 | `python m1_task_a_select.py --stage val` | 조합별 CV 최고 설정을 train 전체로 학습 → val 평가 → 선정 |
| 3 | A·M3 최종 학습 + test 1회 | `python train_task_a.py` | 선정 모델 학습 → val로 보정 → test 1회 → `model_artifacts/task_a/` 저장 |
| 4 | B·M1 빠른 점검 | `python m1_task_b_select.py --stage all --quick` | |
| 5 | B·M1 CV + val 선정 | `python m1_task_b_select.py --stage all` | v3.1 규칙 vs 시퀀스 모델 3종 |
| 6 | B·test 1회 | `python m1_task_b_select.py --stage test` | 모델을 채택했을 때만 `model_artifacts/task_b/` 저장 |

- CV는 조합이 끝날 때마다 `cv_results.csv`에 한 줄씩 저장합니다. 중간에 멈춰도 다시 실행하면 끝난 조합은 건너뜁니다.
- 일부만 돌리기: `--models logreg,rf,lgbm`, `--imbalance none,class_weight`, `--folds 3`, `--epochs 20`.
- test는 선정마다 한 번만 봅니다. 다시 보려면 `--force-test`가 필요하고 `test_log.csv`에 기록됩니다.

## 3. 선정 규칙

**과제 A (윈도우 1개 → 평지·계단 오르기·계단 내리기·서기·앉기)**
- 주 지표: 데이터셋 균형 macro PR-AUC. 데이터셋마다 클래스별 AP를 평균한 뒤 데이터셋끼리 평균합니다(HuGaDB가 점수를 끌고 가지 않게).
- 게이트: val 계단 재현율 ≥ 0.60(`config.STAIRS_RECALL_FLOOR`, 판단값), 딥러닝은 LightGBM 이상.
- 게이트 통과 후보 중 val 1위와의 차이의 95% CI(사람 단위 부트스트랩)가 0을 포함하고 점수 차이가 0.02(`TIE_MARGIN`) 이하면 동률로 보고, 추론 시간 → 단순성 순으로 고릅니다.
  val이 데이터셋마다 4명이라 CI만으로 동률을 판정하면 거의 모든 후보가 동률이 되어, 점수 차이 조건을 더했습니다.
  ECE는 선정 기준에서 뺐습니다(2026-12-11). 동률 후보가 없어 실제 선정에 쓰인 적이 없었고, 확률 보정 결과 확인용으로 `train_task_a.py`에서만 보고합니다.
- 진단: `val_results.csv`의 `ig_ap_pressure_only`, `ig_ap_imu_only` — IG val에서 한쪽 채널만 남겼을 때의 AP.

**과제 B (100 Hz 샘플마다 닿음 확률 → 닿음·떨어짐 시각)**
- 정답: GAITRite 걸음(IG만). (세션, 발)마다 첫 닿음~마지막 떨어짐 구간 안에서만 학습·평가합니다.
- 주 지표: ±50 ms 닿음 F1과 떨어짐 F1의 평균. ±150 ms 값도 함께 냅니다.
- 모델이 v3.1 규칙보다 높고 차이의 95% CI가 0을 넘을 때만 모델을 채택하고, 아니면 규칙을 유지합니다.
- 기준선 확인: 규칙의 ±150 ms 닿음 재현율이 전체 0.815로, 전처리 S10 검증의 매칭률 81.5%와 같습니다.

## 4. 데이터 구성과 기본 정책 (`gait/config.py`에서 변경)

| 항목 | 기본값 | 이유 |
|---|---|---|
| A 데이터셋 | IG, HuGaDB | 라벨이 있는 두 곳. Grouvel은 라벨 없음 |
| slow_walk | flat_walk로 합침 | IG에만 있고 SP 뜻이 확인되지 않음 |
| HuGaDB other | 뺌 (`OTHER_POLICY='reject'`면 거부 클래스) | 달리기·자전거 등이 섞여 있음 |
| gaitpdb | A에서 뺌 | flat_walk 한 클래스뿐이라 데이터셋별 PR-AUC를 계산할 수 없음 |
| gaitpdb 파킨슨 환자 | 쓸 때도 뺌 | 원천데이터 조사 문서: 파킨슨은 학습 제외 |
| 증강 | IMU 회전 ±30°, 진폭 ±10%, 시간 ±10%, 압력/IMU 가림 20% | train에서만 |

train 8,748 · val 5,994 윈도우(test는 M1에서 읽지 않음). 사람 수는 IG 14/4/4, HuGaDB 10/4/4(train/val/test)라 val·test 점수의 신뢰구간이 넓습니다.

## 5. 결과물

```
results/task_a/  cv_results.csv  val_results.csv  val_preds/*.npz  selection.json  report.md  test_log.csv
results/task_b/  cv_results.csv  val_results.csv  models/*.keras  selection.json  report.md  test_results.json
model_artifacts/ registry.csv  task_a/<시각>_<모델>_<불균형>/{model.keras|model.joblib, postprocess.json, metadata.json}
```
`postprocess.json`의 온도·클래스 오프셋은 `gait/postprocess.apply(P, T, bias)`로 적용합니다.

## 6. 폴더 구성

```
gait/config.py       경로·라벨 정책·그리드·선정 기준
gait/data.py         M0: 윈도우 읽기, 마스크, 사람 단위 fold, 증강
gait/features.py     특징 기반 모델용 특징
gait/classic.py      로지스틱 회귀 · 랜덤 포레스트 · LightGBM
gait/deep.py         1D-CNN · CNN-BiLSTM · TCN (인코더 = 'encoder' 하위 모델, M2·M6에서 재사용)
gait/imbalance.py    불균형 처리 5종
gait/metrics.py      PR-AUC(데이터셋 균형), ECE, Brier, 계단 재현율, 사람 단위 부트스트랩
gait/postprocess.py  온도 보정, 클래스별 오프셋
gait/events.py       B: IG 100 Hz 시퀀스, GAITRite 정답, 이벤트 추출·매칭
gait/deep_seq.py     B: 시퀀스 모델
gait/ours.py         우리 인솔: frames CSV 읽기, ADC→전도도→2점 정규화(보정), 끊김 기준 구간 나누기
gait/inference.py    우리 인솔: 저장된 A·B 모델 불러와 추론(입력 정규화·중력 방향 맞춤 포함)
gait/gait_metrics.py 우리 인솔: 규칙 닿음 검출, 걸음별 센서 압력·보행 패턴 지표, 세션 요약
gait/baseline.py     우리 인솔: 개인 기준선(발마다 20걸음) 만들기·평소 대비 변화 정도
ours_run.py          우리 인솔: 시연용 실행 파일(보정 → 분석 → 기준선/비교 → 보고서·그림)
make_rehearsal_csv.py 시제품 없이 리허설용 모사 CSV 만들기(IG 공개 데이터 → 우리 CSV 형식)
```

## 7. 우리 인솔 데이터: 시연에서 바로 분석 (`ours_run.py`)

웹 대시보드가 저장한 frames CSV(MVP 가이드 v3.1 형식: `side, seq, sample_idx, t_ms, p1_inner, p2_outer, p3_heel, acc_*, gyro_*, label` + 출처 열)를 읽어 센서별 압력, 보행 패턴, 평소 대비 변화를 계산합니다. 데이터 수집 자체는 대시보드(JS)에서 하고, 이 코드는 저장된 CSV를 분석합니다.

### 7-1. 시연 순서

```bash
# ① 보정 녹화(사람마다 한 번): 발 들기 3초(라벨 없음) → 두 발로 서기 3초(label = standing)
python ours_run.py --user P01 --calib 보정.csv
#    standing 라벨이 없으면 시간으로 지정: --zero-s 0 3 --one-s 3 6

# ② 평지 걷기(label = flat_walk): 발마다 유효 걸음 20개가 모일 때까지. 첫 세션들은 자동으로 기준선이 됨
python ours_run.py --user P01 --frames 걷기1.csv

# ③ 이후 세션: 기준선과 자동 비교(평소와 비슷 / 조금 다름 / 많이 다름)
python ours_run.py --user P01 --frames 걷기2.csv

# 대시보드 저장 폴더를 감시하며 새 CSV가 생길 때마다 바로 분석(Ctrl+C로 끝)
python ours_run.py --user P01 --watch "C:/.../대시보드_저장폴더"
```

| 옵션 | 뜻 |
|---|---|
| `--mode auto` (기본) | 기준선이 확정 전이면 걸음을 기준선에 보태고, 확정 뒤에는 비교 |
| `--mode baseline / compare / analyze` | 기준선에만 보탬 / 비교만 / 분석만(기준선·비교 없음) |
| `--reset-baseline` | 기준선을 새로 모음. 기존 파일은 `*_old_<시각>`으로 보관(지우지 않음) |
| `--events auto / model / rule` | 닿음·떨어짐 검출: 자동 선택(기본) / B 모델만 / v3.1 규칙만 |
| `--no-activity` | 과제 A 동작 인식을 건너뜀(라벨이 없는 걸음은 모두 걷기로 봄) |
| `--no-plot` | 그림 생략 |
| `--results 폴더` | 결과 폴더 바꾸기(기본 `ours_results/`) |

시제품 없이 미리 돌려 보려면 리허설용 모사 CSV를 만듭니다(공개 데이터 IG 한 사람을 우리 형식으로 바꾼 것, 실제 사용자 데이터 아님).

```bash
python make_rehearsal_csv.py --out rehearsal          # calib.csv, walk_NP.csv(보통), walk_FP.csv(빠르게), walk_SP.csv(느리게)
python ours_run.py --user REHEARSAL01 --calib rehearsal/calib.csv --frames rehearsal/walk_NP.csv
python ours_run.py --user REHEARSAL01 --frames rehearsal/walk_FP.csv rehearsal/walk_SP.csv
```

### 7-2. 처리 과정

1. **압력**: ADC → 전도도(µS) → 2점 정규화(발 듦 = 0, 두 발로 섬 = 1). 보정 파일이 없으면 대시보드 정규화 열(`p*_norm`), 그것도 없으면 걷기 녹화 자체로 보정하고 경고를 남깁니다. 값은 상대값이며 kg·N이 아닙니다.
2. **동작(과제 A)**: 2초 창으로 걷기 구간을 고릅니다. CSV에 `label`이 있으면 라벨을 우선합니다. `label`은 한글(평지 걷기)·밑줄 코드(flat_walk)·DB 코드(flat-walk)를 모두 받고(`config.LABEL_ALIASES`, `ours.label_codes`), 모르는 글자는 `other`로 봅니다. (2026-12-09: 한글 라벨이 코드와 안 맞아 걷기 걸음이 0으로 나오던 문제 수정)
3. **닿음·떨어짐(과제 B)**: B 모델과 v3.1 규칙(발 합계 − 자동 기준, 켜짐 0.15·꺼짐 0.08)을 둘 다 돌리고, 발마다 유효 걸음 수가 규칙의 80% 미만이면 규칙을 씁니다.
4. **걸음별 지표**: 센서별 최대·평균·누적 압력, 압력 분담 %, 최대 압력 시점; 분당 걸음 수, 주기, 지지·공중 시간, 지지 비율, 착지 유형, 뒤꿈치→앞발 이동 시간, 안쪽/바깥쪽 비율, 착지 충격. 유효 걸음은 지지 0.2–2.0초, 주기 0.6–2.5초, 끊김·결측 없음.
5. **기준선**: 평지 걷기(flat_walk) 유효 걸음 발마다 앞 20개. 여러 세션에 걸쳐 모아도 됩니다.
6. **변화 정도** = (이번 평균 − 기준선 평균) ÷ 기준선 표준편차(하한 있음). |값| < 1 평소와 비슷, 1–2 조금 다름, 2 이상 많이 다름.

### 7-3. 결과물

```
ours_results/<사용자>/
  calibration.json            2점 보정값(발·센서별 발 듦/두 발로 섬 전도도)
  baseline_pool.json          기준선에 보탠 세션 목록
  baseline.json               개인 기준선(confirmed = 발마다 20걸음 채움)
  history.csv                 비교한 세션마다 한 줄(핵심 지표 변화 정도)
  sessions/<시각>_<파일명>/
    steps.csv                 걸음마다 한 줄(모든 지표, 유효 여부와 이유, 동작)
    profiles.npy              걸음별 지지 구간 압력 곡선 [걸음, 센서 3, 101점]
    summary.json              요약(발별 평균·표준편차, 경고, 사용 모델)
    report.md                 사람이 읽는 보고서(동작 구성, 센서별 압력, 보행 패턴, 평소 대비 변화)
    figure.png                지지 구간 압력 곡선(이번 vs 기준선) + 변화 정도 막대
    change.csv                지표별 기준선·이번·변화 정도(비교한 세션만)
```

### 7-4. 주의

- A·B 모델은 공개 데이터로만 학습한 **본 학습 버전**(registry.csv `quick=False`: A `20261208_103634_rf_none`, B `20261208_104630_tcn_seq`)이고, 우리 인솔에서 검증되지 않았습니다. 과제 A는 학습 때 없던 9채널 조합(압력+가속도+자이로)으로 들어갑니다.
- 인솔 측정을 1초 50번(50Hz)으로 낮추기로 했습니다(2026-12-09). 50Hz 입력은 `gait/ours.py`가 100Hz로 보간하므로 코드는 그대로 돕니다. test 데이터로 50Hz를 흉내 낸 실험에서 A PR-AUC 0.9312 → 0.9305, B 주 지표 0.9823 → 0.9810으로 거의 같았지만, 계단 내리기 재현율이 0.931 → 0.884로 떨어졌습니다. 자세한 내용은 `DB 모델링/Supabase 설계 v3/README.md` 8절에 있습니다.
- 걸음 수가 모델과 규칙에서 크게 다르거나 좌우 분당 걸음 수·공중 시간이 어긋나면 경고를 남깁니다. 보정에서 서기와 발 듦의 ADC 차이가 작아도 경고합니다.
- 변화 정도의 경계(1, 2), 규칙 임계값, 유효 걸음 범위는 판단값입니다(`gait/config.py`의 "우리 인솔" 절에서 변경).
- 착지 각도(자이로)는 좌우 축 부호가 확인되지 않아 계산하지 않습니다.
- 결과는 진단이 아니라 측정된 특징과 본인 평소의 비교입니다.
