# S-09-F 낚시 놓침 QA

| ID | 상위 ID | 반영 내용 | 근거·확인 경로 |
| --- | --- | --- | --- |
| SCR-S09F-IDLE | S-09F-05 | 끌어올리기에서는 뒤꿈치 입력 4초에 바가 가득 찬다. 남은 시간은 8초에서 시작하며 발 입력이 없을 때만 줄어든다. 던지기와 입질은 2초를 유지한다. | 사용자 QA 요청, `/game/fishing?state=reel` |
| SCR-S09F-IDLE-BAR | SCR-S09F-IDLE | 뒤꿈치 입력이 없으면 바가 남은 시간과 같은 비율로 줄어들고 0초에서 함께 비워짐. 다시 누르면 현재 길이에서 증가 | 사용자 추가 QA 요청, `holdClock.test.js` |
| SCR-S09F-LOST | SCR-S09F-IDLE | 0초 도달 시 기존 획득 카드에 “물고기를 놓쳤어요...” 표시, 다시 던지기·그만 낚기 유지 | 사용자 QA 요청, `/game/fishing?state=lost` |
| SCR-S09F-ESCAPE | SCR-S09F-LOST | 물고기가 작아지며 아래로 이동·사라짐. 동작 줄이기 환경에서는 이동 생략 | 사용자 QA 요청, 기존 물고기 에셋 재사용 |
| SCR-S09F-RECORD | SCR-S09F-LOST | 놓침은 도감·기존 획득 기록 유지. 놓침 후 획득 0마리는 예시 3마리로 대체하지 않음 | 획득과 놓침 상태 분리, `holdClock.test.js` |
| SCR-S09F-RESULT-MOBILE | S-09F-10 | 이음이 크기를 화면 높이에 맞추고 결과 본문을 스크롤해 마지막 물고기 이름까지 확인할 수 있습니다. ‘한 번 더 하기’와 ‘도감 보기’는 화면 하단에 표시합니다. | 모바일 화면 캡처와 사용자 요청. `/game/fishing?state=result` |

## 시간 설정

DEC-S09F-IDLE (상위 SCR-S09F-IDLE): 사용자 확인에 따라 성공까지 필요한 누름 시간은 4초, 입력 없는 시간의 제한은 8초로 변경했습니다. 각 값은 `mocks/fishing.js`의 `reelHoldMs`와 `holdClock.js`의 `REEL_IDLE_LIMIT_MS`에서 관리합니다.
