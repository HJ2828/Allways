import test from 'node:test';
import assert from 'node:assert/strict';
import { getLiveDeviceOverview } from './liveDevice.js';

const lightFoot = (side, deviceName) => ({
  status: 'connected',
  deviceName,
  info: {
    packetFmt: 0x14,
    sampleRateHz: 200,
    batteryPercent: 87,
    charging: false,
    side,
  },
  lastPacketAt: 1000,
  sensorStatus: ['normal', 'normal', 'normal'],
});

test('라이트 기기는 센서별 상태를 확인 불가로 표시한다', () => {
  const view = getLiveDeviceOverview(
    {
      left: lightFoot('left', 'CLIP-L'),
      right: { status: 'idle', info: null, lastPacketAt: null, sensorStatus: [] },
    },
    1500,
  );
  assert.equal(view.sensorSummary, '확인 불가');
  assert.equal(view.sensorStatusAvailable, false);
  assert.equal(view.left.batteryPercent, 87);
  assert.equal(view.left.received, '수신 200Hz');
});
