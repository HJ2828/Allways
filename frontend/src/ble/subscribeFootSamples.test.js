import assert from 'node:assert/strict';
import test from 'node:test';
import { createFootSampleTracker } from './subscribeFootSamples.js';

test('one connected foot delivers its samples once and stops on disconnect', () => {
  const received = [];
  const unavailable = [];
  const track = createFootSampleTracker(
    (side, sample, at) => received.push([side, sample.pressure.heel, at]),
    (side) => unavailable.push(side),
  );
  const at = Date.now();
  const packet = { receivedAtMs: at, samples: [
    { pressure: { heel: 100 }, offsetMs: 0 },
    { pressure: { heel: 200 }, offsetMs: 10 },
  ] };
  const state = {
    left: { status: 'idle', lastPacketAt: null, latestPacket: null },
    right: { status: 'connected', lastPacketAt: new Date(at).toISOString(), latestPacket: packet },
  };
  track(state, at);
  track(state, at + 100);
  assert.deepEqual(received, [['right', 100, at], ['right', 200, at + 10]]);
  track({ ...state, right: { ...state.right, status: 'disconnected' } }, at + 200);
  assert.deepEqual(unavailable, ['right']);
});
