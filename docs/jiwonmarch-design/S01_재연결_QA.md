# S-01 걸음 재설정·다시 연결 진입 QA

| ID | 상위 ID | 반영 내용 | 근거·확인 경로 |
| --- | --- | --- | --- |
| SCR-S01-MY-WALK | REQ-01, S-01 | 기기의 ‘내 걸음 다시 만들기’는 연결 흐름 없이 S-12로 직접 이동. 닫으면 기기로 복귀 | 후속 사용자 QA 승인, `/my-walk` |
| SCR-S01-RECONNECT | REQ-01, S-01 | 기기의 ‘다시 연결’은 S-01c-1 세 상태로 진입하며 연결 후 기기로 복귀. S-12로 이동하지 않음 | 후속 사용자 QA 승인, Figma `1251:10157` |
| SCR-S01-RECONNECT-INTRO | SCR-S01-RECONNECT | 사용자 QA에 따라 시작 문구 아래 20px 원형 로딩 표시 추가. API 준비 후 2초에 찾기 화면으로 전환하며 영상 종료를 기다리지 않음. 캐릭터 모션은 공통 컴포넌트로 이어짐 | Figma `1251:10343` 및 후속 사용자 승인; `/device?state=reconnect` |
| SCR-S01-RECONNECT-SEARCH | SCR-S01-RECONNECT | 왼발·오른발 행을 0.6초 간격으로 표시. 오른발 찾기 점을 0.4초씩 9단계 반복한 뒤 양발 완료로 자동 전환. 복귀 버튼 비활성화 | Figma `1251:10352`; `/device?state=reconnect-searching` |
| SCR-S01-RECONNECT-DONE | SCR-S01-RECONNECT | 양발 완료 표시, ‘기기로 돌아가기’ 활성화. 사용자가 눌러 기기 화면으로 복귀 | Figma `1251:10382`; `/device?state=reconnect-done` |
| API-S01-RECONNECT | SCR-S01-RECONNECT | 기존 `getInsolePairing()` 시연 데이터 재사용. 화면 이탈 시 타이머 정리, 실패 시 재시도·기기 복귀 제공 | `frontend/src/api/device.js`, S-01 README |

SCR-S01-CONNECT-ENTRY (상위 REQ-01, S-01): 기존 ‘연결 끊기 → 연결 하기’ 흐름의 완료 버튼을 ‘양발 연결하기’에서 ‘내 걸음 만들기’로 변경한다. 시작 안내에는 재연결 화면과 같은 위치·크기·색의 원형 로딩 표시를 재사용한다. S-12로 이동하는 기존 동작과 연결 타이밍은 유지한다.

## 사람이 결정해야 할 것

DEC-S01-RECONNECT (상위 SCR-S01-RECONNECT): 이번 프론트 시연에 추가 결정 사항은 없습니다. 후속 사용자 QA에 따라 기존 연결 화면의 모션 종료 대기와 행·점 애니메이션을 재사용합니다. 완료 후 복귀 버튼을 누르면 문구를 흐리게 하고 이음이가 선 자세가 된 뒤 기기로 돌아갑니다. Figma 배치·문구·완료 목적지는 유지합니다. 실제 센서 연결·서버 저장은 기존 프론트 범위 밖입니다.
