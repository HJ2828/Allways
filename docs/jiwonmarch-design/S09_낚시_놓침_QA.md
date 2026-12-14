# S-09-F 낚시 놓침 QA

| ID | 상위 ID | 반영 내용 | 근거·확인 경로 |
| --- | --- | --- | --- |
| SCR-S09F-IDLE | S-09F-05 | 끌어올리기에서 발 입력이 없으면 남은 시간 감소. 뒤꿈치 입력 중에는 유지하며 기존 2초 누적 진행 | 사용자 QA 요청, `/game/fishing?state=reel` |
| SCR-S09F-IDLE-BAR | SCR-S09F-IDLE | 뒤꿈치 입력이 없으면 바가 남은 시간과 같은 비율로 줄어들고 0초에서 함께 비워짐. 다시 누르면 현재 길이에서 증가 | 사용자 추가 QA 요청, `holdClock.test.js` |
| SCR-S09F-LOST | SCR-S09F-IDLE | 0초 도달 시 기존 획득 카드에 “물고기를 놓쳤어요...” 표시, 다시 던지기·그만 낚기 유지 | 사용자 QA 요청, `/game/fishing?state=lost` |
| SCR-S09F-ESCAPE | SCR-S09F-LOST | 물고기가 작아지며 아래로 이동·사라짐. 동작 줄이기 환경에서는 이동 생략 | 사용자 QA 요청, 기존 물고기 에셋 재사용 |
| SCR-S09F-RECORD | SCR-S09F-LOST | 놓침은 도감·기존 획득 기록 유지. 놓침 후 획득 0마리는 예시 3마리로 대체하지 않음 | 획득과 놓침 상태 분리, `holdClock.test.js` |

## 사람이 결정해야 할 것

DEC-S09F-IDLE (상위 SCR-S09F-IDLE): 제한 시간은 요청에 값이 없어 초기값 5초로 적용했습니다. 최종 체감 시간은 [확인 필요]입니다. `holdClock.js`의 `REEL_IDLE_LIMIT_MS`에서 조정할 수 있습니다.
