# iPhone/iPad용 애니메이션 WebP

- 사용자 제공 `LG_mascot_animation_22_v6/WebP_아이폰용`의 22개 원본을 내용 변경 없이 복사했습니다. 번호에 대응하는 기존 WebM과 같은 영문 파일명을 사용합니다.
- 모두 720×720 투명 애니메이션이며 1.5~7.4초입니다. 반복 횟수는 원본에서는 무한 반복이지만, 앱의 `Ieumi`에서는 기존 `loop`, `paused`, `holdAt`, `reverse`, `reverseRate`, `onEnded` 동작을 따릅니다.
- 파일명 앞 번호와 영문 모션은 상위 `character/README.md` 표와 같습니다. 화면에서는 에셋을 직접 import하지 않고 공통 `Ieumi`를 사용합니다.
- iPhone/iPad와 WebM 대체 경로에서 사용합니다. WebP 로딩·해독 실패 시 기존 모션별 투명 PNG로 표시합니다. 이미지 픽셀·투명도·프레임 길이는 수정하지 않았습니다.
