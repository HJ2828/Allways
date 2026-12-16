// 하이파이 인솔 v3.2 BLE 연결 정보 (설명서 "BLE 연결 정보" 표)
// docs/minjuyang726/인솔_하이파이_v3.2_데이터_형식_설명서.md
export const SERVICE_UUID = '4c470001-0000-4000-8000-494e534f4c45';
export const DATA_UUID = '4c470002-0000-4000-8000-494e534f4c45'; // Notify, 초당 50패킷
export const STATUS_UUID = '4c470003-0000-4000-8000-494e534f4c45'; // Read + Notify, 6바이트
// 진동 명령(4c470004-…, Write)은 모터를 아직 달지 않아 쓰지 않습니다.

export const DEVICE_NAME = Object.freeze({
  left: 'INSOLE-L',
  right: 'INSOLE-R',
});

export const DEVICE_NAMES = Object.freeze({
  left: Object.freeze(['INSOLE-L', 'CLIP-L']),
  right: Object.freeze(['INSOLE-R', 'CLIP-R']),
});
