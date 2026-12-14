# 공통 iOS 투명 영상 QA

| ID | 상위 ID | 수정 내용 | 근거 |
| --- | --- | --- | --- |
| SCR-IEUMI-IOS-ALPHA | S-03, S-08, S-01, S-09 | iPhone Chrome을 일반 Chrome으로 보던 판별 오류 수정. iPhone/iPad는 브라우저 이름과 관계없이 사용자 제공 투명 애니메이션 WebP 사용 | 사용자 배포 후 QA 및 v6 WebP 22개 제공 |
| SCR-IEUMI-IPAD-DESKTOP | SCR-IEUMI-IOS-ALPHA | MacIntel 또는 Macintosh UA에 다중 터치가 있는 iPad 데스크톱 모드도 대체 표시 | 기존 공통 Ieumi의 PNG 대체 구조 확장 |
| SCR-IEUMI-WEBM-COMPAT | SCR-IEUMI-IOS-ALPHA | macOS Safari·WebM 오류도 WebP 대체, 데스크톱·Android 지원 브라우저는 WebM 유지. 기존 에셋·props·안전 타이머 유지 | components/README 및 ieumiVideoSupport.test.js |
| SCR-IEUMI-WEBP-ASSETS | SCR-IEUMI-IOS-ALPHA | 모션 번호로 22개 원본을 영문 파일명에 대응하여 webp/에 추가. 원본 해시·720×720·투명도·프레임 길이 확인 | 사용자 제공 LG_mascot_animation_22_v6/WebP_아이폰용 |
| SCR-IEUMI-WEBP-CONTROL | SCR-IEUMI-IOS-ALPHA | 원본 시간·알파 합성을 유지하고 반복·한 번 재생·일시정지·자세 유지·되감기·종료 콜백 제공. 15초 제한·실패 시 PNG 대체 | ieumiWebpAnimation.test.js, components/README |

## 사람이 결정해야 할 것

DEC-IEUMI-IOS-MOTION (상위 SCR-IEUMI-IOS-ALPHA): 사용자 제공 애니메이션 WebP를 사용하므로 HEVC 변환 원본은 필요하지 않습니다. iPhone 실기기에서 검은 배경 해소·재생 속도·메모리·일시정지·연결 완료 전환 확인은 [확인 필요]입니다.

## 검증 결과

QA-IEUMI-WEBP (상위 SCR-IEUMI-WEBP-CONTROL): 판별·파서·시간 제어·알파 합성 관련 테스트 15개, 전체 22개 모션의 기기별 렌더링 분기, 원본 1,322개 프레임의 해독·알파 채널, 린트·빌드를 확인했습니다. 전체 테스트는 63개 중 62개 통과이며 기존 `S09-drum/drumTrack.test.js`의 노트 수 기대값(254)과 현재 데이터(129) 불일치 1개는 이번 변경 범위 밖입니다.
