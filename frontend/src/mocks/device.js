// S-01 기기 화면 가짜 데이터

/** @type {import('../api/types.js').InsolePairing} */
export const insolePairing = {
  // Figma "S-01c-1 연결 전": 왼발은 연결됨, 오른발은 찾는 중
  insoles: [
    { side: 'left', deviceName: 'INSOLE-L', status: 'connected' },
    { side: 'right', deviceName: 'INSOLE-R', status: 'searching' },
  ],
};

// S-01 Figma 하이파이 UI의 시연 데이터. 실제 인솔 연결·ThinQ 연동은 하지 않습니다.
export const deviceOverview = {
  default: {
    kind: 'dashboard',
    title: '양쪽 인솔이 잘 연결돼 있어요.',
    indicator: 'both',
    left: { batteryPercent: 82, batteryTone: 'good', status: 'recording', received: '수신 50Hz' },
    right: { batteryPercent: 76, batteryTone: 'good', status: 'recording', received: '수신 50Hz' },
    sensorSummary: '정상',
    sensorDetails: {
      left: ['normal', 'normal', 'normal'],
      right: ['normal', 'normal', 'normal'],
    },
    lastReceivedAt: '09:41:07',
  },
  'S-01b': {
    kind: 'dashboard',
    title: '연결 상태를 확인해주세요.',
    indicator: 'right-off',
    left: { batteryPercent: 18, batteryTone: 'warning', status: 'recording', received: '수신 —', charging: true },
    right: { batteryPercent: 9, batteryTone: 'critical', status: 'waiting', received: '수신 —' },
    sensorSummary: '확인 필요',
    sensorDetails: {
      left: ['broken', 'normal', 'normal'],
      right: ['normal', 'broken', 'saturated'],
    },
    lastReceivedAt: '09:41:07',
  },
  disconnected: {
    kind: 'disconnected',
    title: '연결 상태를 확인해주세요.',
    indicator: 'both-off',
    left: { batteryPercent: null, batteryTone: 'good', status: 'disconnected', received: '수신 —' },
    right: { batteryPercent: null, batteryTone: 'good', status: 'disconnected', received: '수신 —' },
    sensorSummary: '확인 필요',
    lastReceivedAt: '—',
  },
};
