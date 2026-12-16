/**
 * 감도 보정의 한 단계.
 * @typedef {Object} CalibrationSensitivity
 * @property {'low' | 'normal' | 'high'} id
 * @property {string} label 약함 / 기본 / 강함
 * @property {number} value 슬라이더 기준 위치 (25 / 50 / 75)
 * @property {string} message 현재 감도 안내
 * @property {string[]} guidance 안내 문장
 * @property {{message:string, guidance:string[]}} [warning] 기준 밖에서 표시할 경고
 */

/**
 * 감도 보정 화면 데이터.
 * @typedef {Object} SensitivityCalibration
 * @property {'low' | 'normal' | 'high'} saved 현재 세션에 저장된 감도
 * @property {number} savedValue 연속 감도 값 (0~100)
 * @property {CalibrationSensitivity[]} options 선택 가능한 세 단계
 */

/**
 * 게임 선택 화면의 기록. Figma S-09G-00 기준.
 * @typedef {Object} GameChoice
 * @property {'drum'|'fishing'|'cycling'} id
 * @property {string} title
 * @property {string} description
 * @property {string} record
 * @property {number} [lastHits] 드럼 지난 성공 횟수
 * @property {number} [collectionCount] 발견한 물고기 종류 수
 * @property {number} [collectionTotal] 전체 물고기 종류 수
 * @property {number} [stampCount] 저장한 도장 수
 * @property {number} [stampTotal] 전체 도장 수
 */

// 데이터 형식 (JSDoc). 화면과 api/ 함수는 여기 정의된 필드만 씁니다. (AGENTS.md F9)
// 필드는 누구나 추가할 수 있고, 기존 필드 이름 변경·삭제는 단톡에 먼저 공유합니다. (AGENTS.md F4)
// 날짜는 'YYYY-MM-DD'(그 지역의 날짜), 시각은 ISO 8601 문자열입니다.

/**
 * 한 발의 센서 3곳 눌림 강도. 1(약함) ~ 5(강함). <InsoleMap pressure>와 같은 형식입니다.
 * @typedef {Object} SensorPressure
 * @property {number} forefootInner 엄지 쪽 앞발
 * @property {number} forefootOuter 새끼발가락 쪽 앞발
 * @property {number} heel 뒤꿈치
 */

/**
 * 양발 눌림 강도
 * @typedef {Object} FootPressure
 * @property {SensorPressure} left
 * @property {SensorPressure} right
 */

/**
 * 발을 땅에 디딘 시간 (한 걸음 평균)
 * @typedef {Object} ContactTime
 * @property {number} leftSec 왼발 (초). 예: 0.61
 * @property {number} rightSec 오른발 (초). 예: 0.63
 * @property {number} averageSec 양발 평균 (초). 예: 0.62
 * @property {number} asymmetryPercent 좌우 차이 (%). 예: 3
 */

/**
 * 평소와 비교한 문장
 * @typedef {Object} WalkComparison
 * @property {string} message 비교 문장. 예: "오늘은 평소 이맘때보다 많이 걸었어요"
 * @property {string} baselineDate 비교 기준이 된 날 (YYYY-MM-DD). 화면에서 "11월 28일 평소 걸음과 비교했어요"로 보여줍니다
 */

/**
 * 오늘의 걸음 특징 (S-03 "오늘의 걸음 특징")
 * @typedef {Object} WalkObservation
 * @property {string} title 한 줄 특징. 예: "오른발을 조금 더 오래 디뎠어요."
 * @property {string} note 덧붙이는 말. 예: "평소와 다른지는 기록을 더 모아야 알 수 있어요."
 */

/**
 * 두 발의 착지 각도 (실험 지표, S-03a "두 발의 착지 각도"). 좌우 차이는 화면에서 계산합니다.
 * @typedef {Object} LandingAngle
 * @property {number} leftDeg 왼발 착지 각도 (도). 예: 12.0
 * @property {number} rightDeg 오른발 착지 각도 (도). 예: 14.4
 */

/**
 * S-08 리듬 그래프의 1시간 단위 시연 값. fromHour부터 다음 시각까지.
 * @typedef {Object} ReportRhythmSlot
 * @property {number} fromHour 시작 시각 (0~22)
 * @property {number} leftSec 왼발 걸음 시간 (초)
 * @property {number} rightSec 오른발 걸음 시간 (초)
 * @property {number | null} [beatIntervalSec] 서버에서 제공하는 좌우 교대 간격 (초).
 */

/**
 * 하루 걸음 기록. S-03, S-04, S-08, S-10이 함께 씁니다.
 * @typedef {Object} WalkRecord
 * @property {string} date 기록한 날 (YYYY-MM-DD)
 * @property {WalkComparison} comparison 평소와 비교
 * @property {number} walkMinutes 걸은 시간 (분). 예: 42
 * @property {number} steps 걸음 수. 예: 4532
 * @property {number} stepsPerMinute 분당 걸음. 예: 108
 * @property {number[]} minutesByTwoHours 기존 화면 호환용 2시간 단위 걷기 시간 (분) 12칸
 * @property {{fromHour: number, walkMinutes: number, steps: number}[]} hourlyActivity 00~23시의 1시간 단위 24칸. 시간·걸음 합계는 하루 값과 일치
 * @property {ContactTime} contactTime 좌우 디딘 시간·좌우 차이
 * @property {number} heelStrikePercent 뒤꿈치부터 닿은 걸음 비율 (%). 예: 74 (나머지는 그 외)
 * @property {number} stepIntervalVariationPercent 걸음 간격 변동 (%). 예: 6
 * @property {FootPressure} pressure 발 부위별 눌림 강도
 * @property {WalkObservation} observation 오늘의 걸음 특징
 * @property {LandingAngle} landingAngle 두 발의 착지 각도 (실험 지표, S-03a)
 * @property {string} lastRecordedAt 마지막으로 기록된 시각 (ISO 8601)
 */

/**
 * 보행 지표 분석 준비 진행도 (S-03-CS01 "걸음을 읽고 있어요").
 * 양발 각각 유효 걸음이 requiredSteps만큼 모이면 보행 지표를 보여줍니다.
 * @typedef {Object} AnalysisProgress
 * @property {number} leftSteps 왼발 유효 걸음. 예: 12
 * @property {number} rightSteps 오른발 유효 걸음. 예: 10
 * @property {number} requiredSteps 한 발에 필요한 유효 걸음. 예: 20
 */

/**
 * 이번 주 하루 (요일 줄 한 칸). 월요일부터 일요일까지 7개를 돌려줍니다.
 * @typedef {Object} WeekDay
 * @property {string} date YYYY-MM-DD
 * @property {boolean} walked 걸은 날인지
 * @property {boolean} isToday 오늘인지
 */

/**
 * 인솔이 켜진 발의 연결 상태입니다.
 * @typedef {'both' | 'right-off' | 'left-off' | 'both-off'} InsoleConnection
 */

/**
 * 기기 상태
 * @typedef {Object} DeviceStatus
 * @property {InsoleConnection} connection 켜진 발
 * @property {{ left: boolean, right: boolean }} footContact 지금 발이 땅에 닿아 있는지 (S-03 "지금 발이 닿는 모습")
 */

/**
 * S-01 기기 화면의 Figma 시연 데이터
 * @typedef {Object} DeviceOverview
 * @property {'dashboard'|'onboarding'|'disconnected'} kind 화면 구성
 * @property {string} [title] 화면 안내 문구
 * @property {'both'|'both-off'} [indicator] 상단 인솔 아이콘 상태
 * @property {{batteryPercent:number|null,batteryTone:string,status:string,received:string,charging?:boolean}} [left] 왼발 깔창
 * @property {{batteryPercent:number|null,batteryTone:string,status:string,received:string,charging?:boolean}} [right] 오른발 깔창
 * @property {boolean} [sensorStatusAvailable] 센서별 상태를 확인할 수 있는지
 * @property {string} [sensorSummary] 센서 상태 요약
 * @property {{left:string[],right:string[]}} [sensorDetails] 발별 앞발 안쪽·앞발 바깥쪽·뒤꿈치 상태
 * @property {string} [lastReceivedAt] 마지막 수신 시각
 * @property {string} [leftConnection] 연결 전 화면의 왼발 상태
 * @property {string} [rightConnection] 연결 전 화면의 오른발 상태
 */

/**
 * 하단 탭 배지
 * @typedef {Object} NavBadges
 * @property {number} change 변화 탭 숫자 배지 (0이면 숨김)
 */

/**
 * 깔창 연결 중 한쪽 발의 상태 (S-01c-1 연결 전)
 * @typedef {'connected' | 'searching'} InsolePairStatus
 */

/**
 * 깔창 한 짝 (S-01c-1 연결 전 "왼발 깔창 · INSOLE-L")
 * @typedef {Object} InsolePairItem
 * @property {'left' | 'right'} side 어느 발
 * @property {string} deviceName 기기 이름 (예: 'INSOLE-L')
 * @property {InsolePairStatus} status 연결 상태
 */

/**
 * 깔창 연결 화면 데이터 (S-01c-1)
 * @typedef {Object} InsolePairing
 * @property {InsolePairItem[]} insoles 왼발, 오른발 순서
 */

/**
 * 내 걸음 만들기 준비 확인 항목 (S-12-1 준비 "왼발 연결 · 연결됨")
 * @typedef {Object} MyWalkPrepareCheck
 * @property {'left' | 'right' | 'sensor'} id 항목
 * @property {string} label 항목 이름 (예: '왼발 연결')
 * @property {string} resultText 확인 결과 (예: '연결됨', '양발 모두 정상')
 */

/**
 * S-12-5 완료: 만들어진 내 걸음 요약
 * @typedef {Object} MyWalkSummary
 * @property {number} stepsPerMinute 분당 걸음. 예: 104
 * @property {string} contactBalanceText 좌우 디디는 시간 한마디 (예: '비슷해요')
 * @property {string} stepIntervalText 발걸음 간격 한마디 (예: '고르게 이어져요')
 */

/**
 * 센서 보정 단계 요약 한 줄 (S-02 "보정 단계" 카드)
 * @typedef {Object} CalibrationOverviewRow
 * @property {string} title 단계 이름 (번호 없이). 예: "양발을 차례로 들기"
 * @property {string} detail 걸리는 시간이나 동작. 예: "각 3초"
 */

/**
 * 센서 보정 결과 (S-02-ST01 "보정값 저장" 카드)
 * @typedef {Object} CalibrationResult
 * @property {string} checkedAreas 확인한 부위. 예: "앞발·뒤꿈치·바깥쪽"
 * @property {string} statusLabel 확인 결과. 예: "확인 완료"
 */

/**
 * 센서 보정 동작 한 단계 (S-02-STEP01~06)
 * @typedef {Object} CalibrationStep
 * @property {'lift-left' | 'lift-right' | 'stand' | 'tiptoe' | 'heel' | 'outer-edge'} id 단계 이름 (화면 주소의 ?state= 값과 같음)
 * @property {string} title 단계 제목. 예: "왼발 들기"
 * @property {string} instruction 동작 안내. 예: "왼발을 살짝 들어 주세요."
 * @property {number} holdSec 자세를 유지하는 시간 (초). 예: 3
 * @property {string} nextLabel 다음 단계 버튼 글자. 예: "다음: 오른발 들기"
 */

/**
 * @typedef {Object} StandingCalibrationChannel
 * @property {'left' | 'right'} side
 * @property {'H' | 'M1' | 'M5'} channel
 * @property {number} rOhm 분압 저항(Ω)
 * @property {number} gZeroUs 발 들기 전도도 중앙값(µS)
 * @property {number} gStandUs 두 발 서기 전도도 중앙값(µS)
 */

/**
 * @typedef {Object} StandingCalibrationDraft
 * @property {string} clientCalibrationId 동일 측정 재저장에 재사용할 UUID
 * @property {string} calibratedAt 두 발 서기 측정 완료 시각(ISO 8601)
 * @property {StandingCalibrationChannel[]} channels
 */

/**
 * S-04 변화: 지표 한 줄의 비교 상태
 * @typedef {'collecting' | 'similar' | 'changed'} ChangeMetricStatus
 * collecting: 모으는 중 / similar: 비슷해요 / changed: 달라졌어요
 */

/**
 * S-04 변화: 지표 한 줄
 * @typedef {Object} ChangeMetric
 * @property {'contact-time' | 'rhythm' | 'cadence' | 'first-contact'} id 두 발을 디딘 시간 / 걸음의 리듬 / 분당 걸음 수 / 먼저 닿는 곳
 * @property {string} title 화면에 보이는 이름. 예: "두 발을 디딘 시간"
 * @property {ChangeMetricStatus} status
 */

/**
 * S-04a 변화 안내: 달라진 지표 하나 (어제와 오늘 막대 두 개)
 * @typedef {Object} ChangeItem
 * @property {ChangeMetric['id']} id
 * @property {string} summary 한 문장. 예: "어제보다 천천히 걷고 있어요."
 * @property {string} detail 지표 이름. 예: "분당 걸음 수"
 * @property {number} barMax 막대를 가득 채우는 값. 예: 144
 * @property {{ value: number, label: string }} before 비교하는 날. 예: { value: 108, label: "108걸음" }
 * @property {{ value: number, label: string }} after 오늘
 */

/**
 * S-04 변화 화면 데이터
 * @typedef {Object} ChangeOverview
 * @property {'collecting' | 'changed' | 'similar'} kind 화면 구성. collecting: 걸음 모으는 중 (S-04e-2) / changed: 달라진 점이 있음 (S-04a) / similar: 비슷해요 (S-04e-1)
 * @property {string} compareDay 비교하는 날을 부르는 말. 예: "어제"
 * @property {string} compareDate 비교하는 날짜. 예: "12월 3일(목)"
 * @property {AnalysisProgress} [progress] 오늘 모은 걸음 (collecting)
 * @property {ChangeItem[]} [changes] 달라진 지표 (changed)
 * @property {ChangeMetric[]} metrics 지표별 상태. changed에서는 비슷한 지표만
 * @property {string} [nextStep] 다음 걸음 제안 (changed). 예: "오늘은 평소 걷는 길로 천천히 걸어 보세요."
 */

/**
 * S-04b 비교할 날 없음: 비교할 수 있는 이전 날이 하나도 없을 때
 * @typedef {Object} ChangeEmpty
 * @property {'empty'} kind
 * @property {number} requiredSteps 비교할 수 있는 날이 되는 한 발 걸음 수. 예: 40 ("좌우 각 40걸음 넘게")
 */

/**
 * S-04c 세부 분석에서 견주는 날 하나
 * @typedef {Object} DetailDayName
 * @property {string} date YYYY-MM-DD
 * @property {string} title 위쪽 날짜 칸. 예: "11월 30일(월)", "오늘 · 12월 4일"
 * @property {string} name 카드 안에서 부르는 말. 예: "11월 30일", "오늘"
 * @property {string} short 좁은 칸에 쓰는 말. 예: "11. 30", "오늘"
 */

/**
 * S-04c 세부 분석 화면 데이터. before = 이전 날, after = 이후 날(오늘)
 * @typedef {Object} ChangeDetail
 * @property {'detail'} kind
 * @property {DetailDayName} before
 * @property {DetailDayName} after
 * @property {string} headline 한 문장. 예: "11월 30일과 두 발을 디딘 시간이 달라졌어요."
 * @property {{ status: ChangeMetricStatus, description: string, before: {leftSec:number,rightSec:number,asymmetryPercent:number}, after: {leftSec:number,rightSec:number,asymmetryPercent:number} }} contactTime 두 발을 디딘 시간
 * @property {{ status: ChangeMetricStatus, description: string, before: {averageSec:number,variationPercent:number}, after: {averageSec:number,variationPercent:number} }} rhythm 걸음의 리듬 (걸음 간격 평균·변동)
 * @property {{ status: ChangeMetricStatus, before: {heelPercent:number}, after: {heelPercent:number} }} firstContact 먼저 닿는 곳 (뒤꿈치 비율 %, 나머지는 그 외)
 * @property {{ status: ChangeMetricStatus, before: {stepsPerMinute:number}, after: {stepsPerMinute:number} }} cadence 분당 걸음 수
 * @property {{ before: {steps:number,walkMinutes:number}, after: {steps:number,walkMinutes:number} }} amount 걸은 양
 */

/**
 * S-04d 비교할 날 하나
 * @typedef {Object} CompareDay
 * @property {string} date YYYY-MM-DD
 * @property {string} label 화면에 보이는 이름. 예: "어제 · 12월 3일(목)"
 * @property {boolean} comparable 비교할 수 있는지. false면 "걸음이 모자라 비교할 수 없어요"
 * @property {number | null} steps 걸음 수 (comparable일 때)
 * @property {number | null} walkMinutes 걸은 시간 (분, comparable일 때)
 */

/**
 * S-04d 비교할 날 선택 시트의 날짜 목록
 * @typedef {Object} CompareDayList
 * @property {string} monthLabel 목록 위 달 표시. 예: "12월"
 * @property {string} selectedDate 지금 비교하는 날 (YYYY-MM-DD)
 * @property {CompareDay[]} days 최근 날부터
 */

/**
 * @typedef {{method: 'model' | 'rule', steps: number}} AIAnalysisFoot
 */

/**
 * @typedef {{left: AIAnalysisFoot, right: AIAnalysisFoot, warnings: string[]}} AIAnalysisStepCounts
 */

/**
 * @typedef {Object} AIAnalysisDay
 * @property {string} date YYYY-MM-DD
 * @property {string} label 날짜와 요일
 * @property {string} name 날짜 (요일 제외)
 * @property {number} steps 비교 본문의 걸음 수
 * @property {number} walkMinutes 시간대별 기록 합계와 같은 하루 걷기 시간
 * @property {number | null} heelPercent 뒤꿈치 착지 비율
 * @property {AIAnalysisStepCounts | null} aiAnalysis 날짜별로 발마다 사용한 계산 방식과 걸음 수
 * @property {number[] | null} activity 0~24시 1시간 간격 걷기 시간
 * @property {{fromHour:number,walkMinutes:number,steps:number}[] | null} hourlyActivity 24개 시간대의 걷기 시간·걸음 수
 * @property {{fromHour:number,walkMinutes:number,steps:number} | null} selectedActivity Figma의 16~17시 기록
 * @property {ReportRhythmSlot[] | null} rhythm 06~22시 1시간 간격 리듬
 */

/**
 * @typedef {Object} AIAnalysisComparison
 * @property {AIAnalysisDay} before 이전 날
 * @property {AIAnalysisDay} after 이후 날
 * @property {{walkMinutes:number,steps:number} | null} difference 기본 두 날짜의 시간대 합계에서 계산한 차이
 * @property {boolean} [comparable] 두 날짜 모두 서버의 비교 기준을 충족하는지
 * @property {{amount:string,strike:string,rhythm:string}} [headlines] 서버의 기록 비교 문장
 * @property {{modelSteps:number,ruleSteps:number} | null} [aiAnalysis] 이전 비교 응답의 걸음 합계 필드. 날짜별 결과는 before/after.aiAnalysis.
 */

/**
 * @typedef {Object} ParticipantContext
 * @property {string} pseudonym 요청 경로에 쓰는 가명
 * @property {'tester'|'visitor'|'fixture'} participantType 서버가 승인한 참가자 유형
 * @property {'measured'|'demo'|'simulated'} source 기록 출처
 * @property {string | null} expiresAt 체험 만료 시각
 * @property {string} displayId 사람이 읽는 가명
 */

/**
 * @typedef {Object} AnalysisSummary
 * @property {string[]} textLines 화면 안내 문장
 * @property {'llm'|'template'} source 서버의 문장 출처
 */

/**
 * S-10a 가족에게 나눌 내용 (켜면 가족 화면에 보임)
 * @typedef {Object} FamilyShareSettings
 * @property {boolean} shareSteps 이번 주 걸음 수 합계
 * @property {boolean} shareWalkDays 한 주에 걸은 날 수
 * @property {boolean} shareDifferentDays 평소와 달랐던 날 수 (문장은 보내지 않음)
 */

/**
 * 가족에게 보이는 한 주 요약
 * @typedef {Object} FamilyWeek
 * @property {number} weeklySteps 이번 주 걸음 수 합계
 * @property {number} walkDays 걸은 날 수
 * @property {number} differentDays 평소와 달랐던 날 수
 * @property {string} weekLabel 한 주의 기간. 예: "11월 30일 ~ 12월 6일"
 * @property {boolean[]} walkedByDay 7일 전부터 오늘까지 날짜순으로 걸었는지 (길이 8)
 * @property {string[]} dayLabels 날짜순 요일명 (오늘이 마지막)
 * @property {string[]} dayDates 날짜순 YYYY-MM-DD (길이 8)
 */

/**
 * S-10 가족 화면 데이터
 * @typedef {Object} FamilyShare
 * @property {FamilyShareSettings} settings 나눌 내용 설정
 * @property {FamilyWeek} week 가족에게 보이는 한 주 요약
 */

export {};

/**
 * S-06q-01 충전 상세 시연 데이터 (getOuting의 charging).
 * @typedef {Object} InsoleCharging
 * @property {boolean} notificationEnabled 충전 완료 알림의 기본값
 * @property {Array<{side: string, label: string, batteryPercent: number}>} feet 좌우 충전 상태
 */

/**
 * @typedef {Object} PressureDemo
 * @property {number} cycleMs 양발 시연 한 주기
 * @property {number} stanceMs 한 발의 접지 구간
 * @property {Array<[number, number, number]>} frames 뒤꿈치, 바깥 앞발, 안쪽 앞발의 상대 강도
 */

/**
 * 드럼 곡. 음원/정해진 박자가 없으면 1분 랜덤 박자로 대체합니다.
 * @typedef {Object} DrumSong
 * @property {string} id
 * @property {string} title
 * @property {string} description
 * @property {number} bpm
 * @property {'쉬움'|'보통'|'어려움'} difficulty 화면에 표시하는 곡 난이도
 * @property {number} previousHits
 * @property {boolean} [hasRecord] 해당 곡의 저장 기록 유무
 * @property {boolean} locked
 * @property {string|null} audioUrl
 * @property {number} [durationMs] 곡 길이(밀리초), 재생 전 디코딩한 실제 길이로 보정
 * @property {{atMs: number, side: 'left'|'right'}[]|null} chart
 */

/**
 * 드럼 프론트엔드 시뮬레이션 설정. 서버 저장 형식이 아닙니다.
 * @typedef {Object} DrumGame
 * @property {number} durationMs
 * @property {number} countdownMs
 * @property {number} approachMs
 * @property {number} hitWindowMs
 * @property {number} tempoChangeMs
 * @property {number} tempoStep
 * @property {DrumSong[]} songs
 */
