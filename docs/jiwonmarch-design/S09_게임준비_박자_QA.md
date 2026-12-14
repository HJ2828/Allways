# S-09 게임 준비 박자 정합성 QA

| ID | 상위 ID | 반영 내용 | 근거·확인 경로 |
| --- | --- | --- | --- |
| SCR-S09-PREP-BEAT | S-09G-02-3a | 원이 점선에 도달하는 2000ms를 시각·입력·소리의 공통 기준으로 설정 | Figma `1251:15530`, 사용자 QA; `/game?state=posture-3&game=drum` |
| SCR-S09-PREP-BEAT-WINDOW | SCR-S09-PREP-BEAT | 입력 허용 구간을 1800~2200ms로 설정. 박자당 1회·총 3회와 미리 누른 채 유지하는 입력 제외 규칙 유지 | `preparationMachine.js` 및 경계값 테스트 |
| SCR-S09-PREP-BEAT-VISUAL | SCR-S09-PREP-BEAT | 점선 108px·테두리 1.5px 유지. 내부 원은 최대 105px로 점선 안쪽에 닿고 2200ms까지 유지. 3000ms마다 반복 | `PreparationPage.jsx`, `PreparationPage.module.css` |
| SCR-S09-PREP-BEAT-CUE | SCR-S09-PREP-BEAT | 소리·진동을 허용 구간 시작이 아닌 2000ms 도달 시점에 한 번 발생. 마지막 성공 후에도 400ms 전환 대기 동안 시각 시계 유지 | `usePreparation.js` |

## 사람이 결정해야 할 것

DEC-S09-PREP-BEAT (상위 SCR-S09-PREP-BEAT): 사용자 수정 승인에 따라 입력 여유는 전후 0.2초로 적용했습니다. 이번 변경에 추가 결정 사항은 없습니다. 브라우저 시각·소리·진동 체감은 실제 기기에서 확인할 대상입니다.
