# S-09 게임 준비 박자 정합성 QA

| ID | 상위 ID | 반영 내용 | 근거·확인 경로 |
| --- | --- | --- | --- |
| SCR-S09-PREP-BEAT | S-09G-02-3a | 원이 점선에 도달하는 2000ms를 시각·입력·소리의 공통 기준으로 설정 | Figma `1251:15530`, 사용자 QA; `/game?state=posture-3&game=drum` |
| SCR-S09-PREP-BEAT-WINDOW | SCR-S09-PREP-BEAT | 입력 허용 구간을 1800~2200ms로 설정. 박자당 1회·총 3회와 미리 누른 채 유지하는 입력 제외 규칙 유지 | `preparationMachine.js` 및 경계값 테스트 |
| SCR-S09-PREP-BEAT-VISUAL | SCR-S09-PREP-BEAT | 점선 108px·테두리 1.5px 유지. 내부 원은 최대 105px로 점선 안쪽에 닿고 2200ms까지 유지. 3000ms마다 반복 | `PreparationPage.jsx`, `PreparationPage.module.css` |
| SCR-S09-PREP-BEAT-CUE | SCR-S09-PREP-BEAT | 소리·진동을 허용 구간 시작이 아닌 2000ms 도달 시점에 한 번 발생. 마지막 성공 후에도 400ms 전환 대기 동안 시각 시계 유지 | `usePreparation.js` |
| SCR-S09-CHOICES-MOBILE | S-09G | 게임 카드 목록을 스크롤해 마지막 카드까지 볼 수 있습니다. ‘시작하기’는 목록 아래에 표시하고, 짧은 화면에서는 카드의 썸네일과 여백을 줄입니다. | 모바일 화면 캡처와 사용자 요청. `/game` |
| SCR-S09-PREP-MOBILE | S-09G | 준비 화면의 이음이는 재생 형식과 관계없이 캐릭터 영역에 맞추고, 측정 안내와 3초 타이머는 캐릭터 아래에 표시합니다. 화면이 더 짧으면 본문을 스크롤할 수 있습니다. | 모바일 화면 캡처와 사용자 요청. `/game?state=greeting&game=drum`, `/game?state=posture-1&game=drum` |

## 사람이 결정해야 할 것

DEC-S09-PREP-BEAT (상위 SCR-S09-PREP-BEAT): 사용자 수정 승인에 따라 입력 여유는 전후 0.2초로 적용했습니다. 이번 변경에 추가 결정 사항은 없습니다. 브라우저 시각·소리·진동 체감은 실제 기기에서 확인할 대상입니다.
