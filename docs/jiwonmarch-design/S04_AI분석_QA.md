# S-04 AI분석 QA 반영

| ID | 상위 ID | 반영 내용 | 근거·확인 경로 |
| --- | --- | --- | --- |
| SCR-S04-ANALYSIS | REQ-02, S-04 | 기존 변화 기본 화면을 AI분석 화면으로 교체. AI 안내·날짜별 걸음 수·걷기 시간·뒤꿈치 착지·1시간 간격 리듬 비교 | 사용자 승인 Figma `1251:8766`, `1370:8290`; `/change` |
| SCR-S04-DATE-PAIR | SCR-S04-ANALYSIS | 날짜 Dialog에서 2개까지 선택. 선택 해제 가능, 2개일 때 다른 날짜 비활성화, 1개 이하이면 재활성화. 정확히 2개일 때 비교 적용 | Figma `1369:8238` 및 사용자 QA; `/change?state=date-picker` |
| API-S04-ANALYSIS | SCR-S04-ANALYSIS | `getAnalysisDays`, `getAIAnalysisComparison(beforeDate, afterDate)`. 날짜 중복·목록 외 값 검증, 이전 날짜부터 정렬, 기록 삭제 후 빈 결과 반환 | `frontend/src/api/types.js`, `api/aiAnalysis.js` |
| SCR-S04-RHYTHM-COMPARE | SCR-S04-ANALYSIS | 06–22시 16개 시간대, 이전 날 초록·이후 날 버건디 막대와 선택 시간대별 양발 수치 | Figma `1370:8427` |

SCR-S04-HEEL-BAR(상위 SCR-S04-ANALYSIS): 뒤꿈치 74%·80% 막대의 높이를 공통 토큰 `--report-ratio-height`(10px)로 통일한다. 80% SVG의 가로 확장으로 세로 두께가 증가하지 않도록 고정한다.

## 사람이 결정해야 할 것

- DEC-S04-01 (상위 SCR-S04-ANALYSIS) 결정 완료: 최신 Figma의 24시간 기록을 기준으로 12월 3일은 4,825걸음·71분, 17일은 7,537걸음·94분을 사용한다. 사용자 지시에 따라 Dialog의 36분·38분을 보정하고 날짜 목록·본문·차이를 같은 시간대 합계에서 계산한다.
- DEC-S04-02 (상위 SCR-S04-ANALYSIS): AI 말풍선에 남아 있는 `~~`의 최종 문구가 [확인 필요]입니다.
- DEC-S04-03 (상위 API-S04-ANALYSIS): 12월 15·16일의 착지·시간대 지표와 날짜별 집계·AI 연동은 [확인 필요]입니다. 현재는 임의 값을 생성하지 않습니다.

## 날짜별 보행 AI 분석

| ID | 상위 ID | 반영 내용 |
| --- | --- | --- |
| API-S04-AI-STEPS | API-S04-ANALYSIS | 비교 응답의 `ai_analysis.a`는 이전 날짜, `b`는 이후 날짜에 연결한다. `local_date`가 비교 날짜와 일치할 때 각 발의 `event_method_left/right`에 맞춰 `model_steps_left/right` 또는 `rule_steps_left/right`를 사용한다. 화면에는 선택된 걸음 수, 계산 방식, `warnings`만 전달한다. 날짜별 GET도 같은 형식의 요약을 반환한다. |
| SCR-S04-AI-STEPS | API-S04-AI-STEPS, SCR-S04-ANALYSIS | 걸음 카드에 날짜별 AI 분석 걸음을 한 줄씩 표시한다. 분석이 없는 날짜는 해당 줄을 숨긴다. 규칙으로 계산한 발 안내와 서버 경고 문장은 작은 글씨로 표시한다. 기존 비교 기준에 미달해도 날짜별 분석이 있으면 표시한다. |
| QA-S04-AI-STEPS | SCR-S04-AI-STEPS | 서버 없이 `/change`에서 모델·규칙 예시를 확인할 수 있다. 12월 15일과 16일 비교에는 분석 줄이 없다. 서버 모드의 확인 주소는 `/change?before=YYYY-MM-DD&after=YYYY-MM-DD`다. |

근거는 [보행 AI 모델 하루분석의 API 계약](../minjuyang726/07_보행AI모델_하루분석.md) 및 S-04 연동 요청이다.

- DEC-S04-AI-STEPS (상위 API-S04-AI-STEPS) [확인 필요] 서버 배포와 날짜별 실데이터가 준비되면 시연자 계정에서 최종 표시를 확인한다.

## 최신 Figma 반영

- SCR-REPORT-SCROLL-TOP (상위 SCR-S04-ANALYSIS, S-08): 후속 사용자 승인에 따라 떠 있는 버튼을 제거하고 Figma `1251:10487` 형태의 가로로 긴 ‘맨 위로’ 버튼을 각 본문의 마지막에 배치한다. 좌우 여백 20px·높이 56px·버건디 채움을 사용하며 본문과 함께 스크롤되어 내용을 가리지 않는다. 클릭 시 부드럽게 맨 위로 이동하고 움직임 줄이기에서는 즉시 이동한다. 기록 없음·불러오기 본문에는 배치하지 않는다.

- SCR-S04-RHYTHM-CARD-CLICK (상위 SCR-S04-RHYTHM-PLAYBACK): 후속 사용자 QA에 따라 날짜 카드 전체를 하나의 버튼으로 구성한다. 날짜·발·수치·재생 표시를 모두 같은 클릭 영역으로 사용하고 Enter·Space 입력을 지원한다. 내부에 중첩 버튼을 만들지 않으며 데이터가 없는 카드는 전체를 비활성화한다.

- SCR-S04-RHYTHM-PLAYBACK (상위 SCR-S04-RHYTHM-COMPARE): Figma `1432:11350`·`1432:11437`과 사용자 승인에 따라 공통 시간 다이얼 및 날짜별 단독 재생 카드를 추가한다. 선택 날짜의 양발 착지 시간과 박자 점을 동일한 6초 타이머로 재생한다. 날짜 전환 시 0초부터, 일시 정지 후 같은 날짜는 이어 재생, 6초 종료 시 정지한다. 시간 변경·화면 이탈·탭 비활성화에서 재생을 정리한다. 리듬 데이터가 없는 날짜는 재생을 막으며 임의 값을 생성하지 않는다.
- SCR-S04-RHYTHM-BEAT-SYNC (상위 SCR-S04-RHYTHM-PLAYBACK): 한 주기는 `leftSec + rightSec`이며 왼발은 주기 시작, 오른발은 왼발 착지 시간 후 켠다. 같은 이벤트 시점으로 발 색과 각 발 아래 선 위 점을 갱신한다. 동일 6초 축으로 두 날짜의 간격·횟수를 비교한다. 모션 줄이기에서는 깜박임 없이 고정 표시한다.

- SCR-S04-ENTRY-SCROLL (상위 SCR-S04-ANALYSIS): 사용자 QA에 따라 AI분석 탭 클릭과 화면 최초 표시 시 스크롤을 맨 위로 초기화한다. 같은 탭 재선택에도 적용하며 Dialog 내부 상태 변경에는 적용하지 않는다.

- SCR-S04-HOURLY-ACTIVITY (상위 SCR-S04-ANALYSIS): Figma `1423:14596` 및 시간대 컴포넌트의 24개 변형 수치를 반영한다. `hourlyActivity`의 `fromHour`, `walkMinutes`, `steps`를 막대와 선택 표에 함께 사용한다. 마우스 올리기·초점·클릭 시 수치를 갱신한다. Figma의 16–17시 예시는 12분·125걸음 / 23분·346걸음이다.
- SCR-S04-DIALOG-MOTION (상위 SCR-S04-DATE-PAIR): 날짜 Dialog에만 공통 BottomSheet의 선택 기능 `slideIn`을 사용한다. 300ms 동안 화면 아래에서 올라오며 움직임 줄이기 설정에서는 즉시 표시한다. 두 날짜 선택 제한·해제·취소 동작은 유지한다.
- SCR-S04-DATE-DISMISS (상위 SCR-S04-DATE-PAIR, S-04d): AI분석의 날짜 2개 선택과 변화 상세의 비교할 날 선택에서 회색 바를 64px 이상 아래로 당겨 놓으면 시트를 닫는다. 시트에서 고르던 날짜는 본문에 반영하지 않는다. 짧게 당겨 놓으면 시트가 제자리로 돌아온다. 확인 경로는 `/change?state=date-picker`와 `/change?state=S-04e-2&sheet=compare`다.
