import assert from 'node:assert/strict';
import test from 'node:test';
import { createConnectionCheck } from './connectionCheck.js';

test('device and game view share main BLE samples and charging status', async () => {
  const listeners = new Set();
  const sampleListeners = new Set();
  const calls = [];
  const source = {
    left: { status: 'idle', deviceName: null, info: null, packets: 0, lostSamples: 0, lastPacketAt: null, error: null },
    right: { status: 'idle', deviceName: null, info: null, packets: 0, lostSamples: 0, lastPacketAt: null, error: null },
    getSnapshot() { return { left: this.left, right: this.right }; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onSamples(fn) { sampleListeners.add(fn); return () => sampleListeners.delete(fn); },
    async connectFoot(side) { calls.push(['connect', side]); return true; },
    disconnectFoot(side) { calls.push(['disconnect', side]); },
  };
  const view = createConnectionCheck({ connection: source });
  await view.connect('right');
  source.right = {
    ...source.right,
    status: 'connected',
    deviceName: 'INSOLE-R',
    info: { batteryPercent: 53, charging: true, side: 'right', packetFmt: 2 },
    packets: 1,
    lastPacketAt: 1700000000000,
    lastPacketHex: '02 01 00',
  };
  listeners.forEach((fn) => fn());
  assert.equal(view.getState().right.charging, true);
  assert.equal(view.getState().right.batteryPercent, 53);
  const sample = {
    p: [3000, 2300, 2200], acc: [0, 0, 1], gyr: [0, 0, 0],
    tsMs: 1700000000000, seq: 1, fmt: 2,
  };
  sampleListeners.forEach((fn) => fn('right', [sample], 0));
  assert.deepEqual(view.getState().right.latestPacket.samples[0].pressure, {
    heel: 3000, forefootInner: 2300, forefootOuter: 2200,
  });
  assert.equal(view.getState().right.latestPacket.hex, '02 01 00');
  assert.equal(view.getState().right.footState.contactLabel, '모두 닿고 있어요');
  view.close('right');
  assert.deepEqual(calls, [['connect', 'right'], ['disconnect', 'right']]);
});
