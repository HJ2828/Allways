# 바텀시트 드래그 QA

S-06 외출에서 적용한 드래그 닫기를 공통 바텀시트에서도 사용한다. 마우스나 터치로 회색 바를 아래로 끌어 시트를 움직인다. 64px 이상 끌어 놓으면 닫히고, 짧게 당겼다 놓거나 입력이 취소되면 시트가 제자리로 돌아온다. 동작 줄이기 설정에서는 제자리 복귀 애니메이션을 생략한다.

| ID | 상위 ID | 확인 경로 및 동작 |
| --- | --- | --- |
| SCR-S04-DATE-DISMISS | SCR-S04-DATE-PAIR, S-04d | `/change?state=date-picker`, `/change?state=S-04e-2&sheet=compare`에서 바를 끌어 닫는다. 변경 중인 날짜는 적용하지 않는다. |
| SCR-S06-SHEET-DISMISS | S-06c, S-06g-01~03 | `/outing?state=suggestion`과 `ac-off`·`ac-scheduled`·`ac-cooling`에서 바를 끌어 닫으면 시트를 열었던 화면으로 돌아간다. |
| SCR-S09-RESUME-DISMISS | S-09-D, S-09-F, S-09-C | 드럼·낚시·자전거에서 진행 중 다른 하단 탭으로 갔다가 ‘게임’ 탭으로 돌아온다. ‘다시 할까요?’를 끌어 닫으면 이번 시트만 닫고 브라우저 탭에 저장된 진행을 보존한다. 게임으로 다시 돌아오면 시트가 다시 열린다. |
| SCR-S09-DRUM-ERROR-DISMISS | S-09-D | `/game/drum`에서 음원 로딩 오류 안내의 바를 끌어 닫는다. |
| QA-BOTTOM-SHEET-PREVIEW | S-04d | `/dev/components`에서 ‘시트 열기’를 눌러 공통 바의 드래그 닫기를 확인한다. |

관련 산출물은 [S-04 AI분석 QA](./S04_AI분석_QA.md), [S-06 귀가 연결](./S06_귀가_연결.md), [드럼 합주 구현](../HJ2828/02_드럼_합주_구현.md), [낚시 준비노트](../minjuyang726/S09-fishing_준비노트.md), [자전거 준비노트](../minjuyang726/S09-cycling_준비노트.md)다.

## 사람이 결정해야 할 것

- DEC-S09-RESUME-DISMISS (상위 SCR-S09-RESUME-DISMISS) 결정 완료. Drag Handle QA 요청에 따라 드래그로 닫을 때 하던 판을 보존한다. ‘그만하기’는 기존대로 하던 판을 종료한다.
