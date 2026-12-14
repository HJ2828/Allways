"""보행 분석(과제 A 동작 인식, 과제 B 걸음 이벤트) 학습 설정.

경로, 라벨 정책, 선정 기준을 한곳에 모았습니다. 실험 조건을 바꿀 때는 이 파일만 고치면 됩니다.
"""
from pathlib import Path

# ---------------------------------------------------------------- 경로
PROJECT_DIR = Path(__file__).resolve().parents[1]      # .../AI 모델링/보행분석_모델링
AI_DIR = PROJECT_DIR.parent                              # .../AI 모델링
DATA_DIR = AI_DIR / '전처리_산출물_전체'
WINDOWS_DIR = DATA_DIR / 'windows'
TABLES_DIR = DATA_DIR / 'tables'
FRAMES_DIR = DATA_DIR / 'standard'                       # 과제 B는 줄이기(S9) 전 전체 프레임 사용
RESULTS_DIR = PROJECT_DIR / 'results'
ARTIFACTS_DIR = PROJECT_DIR / 'model_artifacts'

SEED = 20261207

# ---------------------------------------------------------------- 입력 (S11과 동일)
FS = 100.0
WINDOW_N = 200
FEATURES = ['p_norm1', 'p_norm2', 'p_norm3', 'acc_x', 'acc_y', 'acc_z', 'gyro_x', 'gyro_y', 'gyro_z']
N_FEATURES = len(FEATURES)
P_IDX, ACC_IDX, GYRO_IDX = [0, 1, 2], [3, 4, 5], [6, 7, 8]
ACC_LSB_PER_G = 2048.0          # 우리 장치 기준 (S4)
GYRO_LSB_PER_DPS = 16.4

# ---------------------------------------------------------------- 과제 A: 동작 인식
A_DATASETS = ['insole_gaitrite', 'hugadb']
A_CLASSES = ['flat_walk', 'stairs_up', 'stairs_down', 'standing', 'sitting']
STAIRS_CLASSES = ['stairs_up', 'stairs_down']
# 대시보드·앱 CSV의 label 열 → 이 코드(밑줄). 한글 라벨과 DB 코드(하이픈)를 모두 받습니다 (DB 설계 v3 6절).
# 걷기 판정(WALK_ACTIVITIES)은 이 코드로 비교하므로, 여기서 못 알아본 글자는 'other'로 둡니다.
LABEL_ALIASES = {
    '평지 걷기': 'flat_walk', '천천히 걷기': 'slow_walk', '계단 오르기': 'stairs_up', '계단 내리기': 'stairs_down',
    '서 있기': 'standing', '앉아 있기': 'sitting', '흔들기·떨어뜨리기 모사': 'shake_drop', '흔들기': 'shake_drop',
    '기타': 'other',
}
LABEL_MERGE = {'slow_walk': 'flat_walk'}   # 결정 표 권고: slow_walk는 IG에만 있고 SP 뜻도 미확인
OTHER_POLICY = 'drop'                      # HuGaDB other(달리기·자전거 등): 'drop' 또는 'reject'(거부 클래스)
USE_GAITPDB_FLATWALK = False               # gaitpdb는 flat_walk 한 클래스뿐이라 평가 불가, 기본 제외
GAITPDB_EXCLUDE_PATIENTS = True            # 조사 문서: 파킨슨 환자는 학습 제외

CV_FOLDS = 5                     # 사람 단위, 데이터셋마다 사람을 고르게 나눔
BOOTSTRAP_REPS = 500             # 사람 단위 부트스트랩
STAIRS_RECALL_FLOOR = 0.60       # 게이트: val 계단 재현율 하한 (판단값, 팀이 조정)
ECE_BINS = 15
# 동률 판정: 1위와 차이의 CI가 0을 포함하고, 점 추정 차이도 TIE_MARGIN 이하일 때만 동률.
# val이 데이터셋마다 4명뿐이라 CI만으로 판정하면 거의 모든 후보가 동률이 됩니다 (빠른 점검에서 확인).
TIE_MARGIN = 0.02                # PR-AUC (판단값)

# 딥러닝 학습
DEEP_MAX_EPOCHS = 40
DEEP_PATIENCE = 6
DEEP_BATCH = 64
DEEP_LR = 1e-3

# 증강 (train에서만)
AUG = dict(
    rotate_max_deg=30.0,         # IMU 무작위 회전: 데이터셋마다 축이 달라 정렬 대신 사용
    scale_range=0.10,            # 채널 묶음별 진폭 ±10%
    stretch_range=0.10,          # 시간 늘이기·줄이기 ±10%
    modality_drop_p=0.20,        # 압력·IMU가 둘 다 있을 때 한쪽을 가릴 확률
)

# 후보 모델 × 하이퍼파라미터 (M1 그리드). 값은 출발점이며 판단입니다.
A_GRID = {
    'logreg':     [dict(C=c) for c in (0.1, 1.0, 10.0)],
    'rf':         [dict(n_estimators=400, max_depth=d, min_samples_leaf=l) for d in (None, 20) for l in (1, 5)],
    'lgbm':       [dict(num_leaves=nl, learning_rate=lr, n_estimators=400) for nl in (15, 63) for lr in (0.05, 0.1)],
    'cnn1d':      [dict(base=b, dropout=0.3) for b in (32, 64)],
    'cnn_bilstm': [dict(base=32, units=u, dropout=0.3) for u in (32, 64)],
    'tcn':        [dict(filters=f, depth=d, kernel=5, dropout=0.2) for f, d in ((32, 5), (64, 4))],
}
IMBALANCE_METHODS = ['none', 'class_weight', 'class_source_weight', 'balanced_batch', 'focal']
FAMILY = {'logreg': 'classic', 'rf': 'classic', 'lgbm': 'classic',
          'cnn1d': 'deep', 'cnn_bilstm': 'deep', 'tcn': 'deep'}
SIMPLICITY_ORDER = ['logreg', 'rf', 'lgbm', 'cnn1d', 'tcn', 'cnn_bilstm']   # 동률일 때 앞쪽 우선

# ---------------------------------------------------------------- 과제 B: 걸음 이벤트
B_DATASET = 'insole_gaitrite'
B_EDGE_MARGIN_S = 0.2            # 인솔 기록 시작·끝 0.2 s 안의 GAITRite 걸음은 제외 (S10 검증과 동일)
B_CROP_N = 300                   # 학습 조각 길이 3 s
B_CROP_STRIDE = 150
B_CONTEXT_S = 1.0                # 라벨 구간 앞뒤로 넣는 입력 문맥
B_ON_THR, B_OFF_THR = 0.55, 0.45 # 확률 → 닿음/떨어짐 히스테리시스
B_MIN_STANCE_S, B_MIN_SWING_S = 0.10, 0.10
B_TOLS_S = (0.05, 0.15)          # 이벤트 매칭 허용오차 ±50 ms, ±150 ms
B_PRIMARY_TOL = 0.05
B_GRID = {
    'cnn_seq':    [dict(base=b, dropout=0.2) for b in (32, 64)],
    'tcn_seq':    [dict(filters=f, depth=d, kernel=5, dropout=0.1) for f, d in ((32, 5), (64, 6))],
    'bilstm_seq': [dict(base=32, units=u, dropout=0.2) for u in (32, 64)],
}
B_MAX_EPOCHS = 40
B_PATIENCE = 6
B_BATCH = 32

# ---------------------------------------------------------------- 빠른 점검 모드 (--quick)
QUICK = dict(folds=2, epochs=3, reps=50, grid_first_only=True)

# ---------------------------------------------------------------- 우리 인솔 (시연에서 받는 사용자 데이터)
# 압력 센서는 3개로 확정: ① 앞발 안쪽 볼, ② 앞발 바깥쪽 볼, ③ 뒤꿈치 (MVP 가이드 v3.1 번호). p_norm1~3 순서와 같음.
OURS_RESULTS_DIR = PROJECT_DIR / 'ours_results'          # 사용자별 보정값·기준선·세션 결과 (가명 ID 폴더)
SENSORS = ['inner', 'outer', 'heel']
SENSOR_KO = {'inner': '앞발 안쪽(①)', 'outer': '앞발 바깥쪽(②)', 'heel': '뒤꿈치(③)'}
# 대시보드 frames CSV의 열 이름 후보 (앞쪽 우선). 열 이름은 소문자로 바꿔서 찾습니다.
OURS_RAW_COLS = [['p1_inner', 'p1_raw', 'p1'], ['p2_outer', 'p2_raw', 'p2'], ['p3_heel', 'p3_raw', 'p3']]
OURS_NORM_COLS = [['p1_norm', 'p_norm1'], ['p2_norm', 'p_norm2'], ['p3_norm', 'p_norm3']]
OURS_ACC_COLS = ['acc_x', 'acc_y', 'acc_z']
OURS_GYRO_COLS = ['gyro_x', 'gyro_y', 'gyro_z']
ADC_MAX = 4095                   # 12비트
ADC_VREF = 3.3
R_DIVIDER_DEFAULT = [3300.0, 4700.0, 2200.0]   # v3.1 출발값 ①②③ (Ω). CSV의 r_divider 열이 있으면 그 값을 씀
IMU_SAT_RAW = 32700              # |int16| 이상이면 IMU 포화 (전처리 S4와 같음)
SEQ_WRAP_MS = 65536 * 20         # 순번(uint16)이 한 바퀴 돌 때 t_ms가 되감기는 폭
GAP_S = 0.5                      # 이보다 긴 끊김에서 구간을 나눔
MIN_SEGMENT_S = 1.0              # 이보다 짧은 구간은 버림
CAL_STAND_MIN_DIFF = 0.05        # 서기 − 발 듦 ADC 차이가 4095의 5% 미만이면 경고 (가이드 v3.1 시험 항목)

# v3.1 규칙 3채널판 (전처리 S7과 같음). 과제 B 모델이 없거나 --events rule일 때 사용
RULE_ON, RULE_OFF = 0.15, 0.08   # 발 전체 정규화 합 − 자동 기준선
RULE_BASELINE_WIN_S = 4.0        # 자동 기준선: 직전 4초 최솟값
RULE_BASELINE_UPDATE_S = 0.5     #             0.5초마다 갱신
STEP_STANCE_S = (0.2, 2.0)       # 유효 걸음: 지지 시간 범위 (S7)
STEP_CYCLE_S = (0.6, 2.5)        #            걸음 주기 범위 (S7)
STRIKE_THR = 0.15                # 착지 유형: 닿은 뒤 처음 이 값을 넘은 부위
STRIKE_WIN_S = 0.02              #            가장 먼저 넘은 부위로부터 20 ms 안에 함께 넘으면 동시
IMPACT_WIN_S = 0.10              # 착지 충격: 닿음 ± 100 ms 안의 |acc| 최댓값
SAT_STEP_MAX = 0.20              # 지지 시간 중 포화 비율이 이보다 크면 그 걸음의 안쪽/바깥쪽 비율을 집계에서 뺌
PROFILE_POINTS = 101             # 지지 구간 압력 곡선: 0~100% 101점
EVENT_SOURCE = 'auto'            # 'auto'(B 모델이 있으면 모델) / 'model' / 'rule'
EVENT_DISAGREE_WARN = 0.20       # 모델과 규칙의 닿음 수가 20% 넘게 다르면 그 발은 규칙을 씀 (판단값)
LR_CADENCE_WARN = 0.10           # 걷는 중 좌우 분당 걸음 수(평균)가 10% 넘게 다르면 한쪽 걸음 검출을 의심 (판단값)
LR_SWING_WARN = 0.30             # 좌우 공중 시간(중앙값)이 30% 넘게 다를 때도 같은 경고 (판단값)

# 과제 A를 우리 데이터에 쓸 때
A_INFER_STRIDE = 100             # 2초 윈도우를 1초씩 밀며 예측하고, 샘플마다 겹친 윈도우 확률을 평균
A_VIEW = 'all'                   # 'all' 관측된 9채널 / 'ig' 압력+가속도 / 'hugadb' 가속도+자이로 (학습에 없던 9채널 조합 대비)
ALIGN_GRAVITY = True             # 모델 입력만: 가속도 평균 방향을 IG의 중력 방향에 맞춰 회전 (지표 계산에는 쓰지 않음)
WALK_ACTIVITIES = ('flat_walk', 'slow_walk')   # 보행 패턴 요약·평소 대비 비교에 쓰는 걸음
BASELINE_ACTIVITIES = ('flat_walk',)           # 개인 기준선에 쓰는 걸음

# 개인 기준선과 평소 대비 변화
BASELINE_STEPS_PER_SIDE = 20     # 왼발·오른발 각각 유효 걸음 20개가 모이면 기준선 확정
COMPARE_MIN_STEPS_PER_SIDE = 20  # 비교 세션도 발마다 20걸음 미만이면 '잠정'으로 표시
CHANGE_LEVELS = (1.0, 2.0)       # |변화 정도| 경계 (판단값). 변화 정도 = (지금 평균 − 기준선 평균) ÷ 기준선 걸음 간 표준편차
CHANGE_WORDS = ('평소와 비슷', '조금 다름', '많이 다름')
SD_FLOOR_REL = 0.05              # 기준선 표준편차가 평균의 5%보다 작으면 5%로 (판단값: 20걸음이 우연히 고를 때 과민 반응 방지)
BOOTSTRAP_BASELINE = 500         # 리듬 일정함·좌우 차이처럼 세션 단위 지표의 기준선 흔들림 추정
