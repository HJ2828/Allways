# 공통 상단 발 모양·수신 시간 버튼 삭제

| ID | 상위 ID | 반영 내용 |
| --- | --- | --- |
| SCR-COMMON-HEADER-REMOVE | S-01, S-02, S-03, S-04, S-09, S-10 | 사용자 기능 삭제 결정에 따라 모든 화면 상단의 발 모양·수신 시간 버튼 및 기기 이동 링크 제거 |
| SCR-DEV-HEADER-REMOVE | SCR-COMMON-HEADER-REMOVE | 개발 확인 페이지에서 해당 버튼 예제 제거 |
| SCR-CALIBRATION-DATA-CLEANUP | SCR-COMMON-HEADER-REMOVE | 보정 화면에서 삭제된 상단 표시만을 위한 기기 상태 API 호출 제거 |

기존 연결 과정의 인솔 그림·연결 상태, 기기 상세 화면의 마지막 수신 정보, 하단 기기 탭은 유지합니다. 상단 버튼 컴포넌트와 전용 스타일을 제거하고 공통 컴포넌트 문서를 갱신했습니다. 관련 API의 기존 필드는 다른 화면의 사용을 위해 유지합니다.

## 사람이 결정해야 할 것

DEC-COMMON-HEADER-REMOVE (상위 SCR-COMMON-HEADER-REMOVE): 사용자의 삭제 결정으로 추가 결정 사항은 없습니다.
