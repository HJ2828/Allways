import assert from 'node:assert/strict';
import test from 'node:test';
import { canUseAlphaWebm } from './ieumiVideoSupport.js';

const iphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';

for (const browser of [
  'CriOS/130.0.0.0 Mobile/15E148 Safari/604.1',
  'Version/18.0 Mobile/15E148 Safari/604.1',
  'FxiOS/130.0 Mobile/15E148 Safari/605.1.15',
  'EdgiOS/130.0 Mobile/15E148 Safari/605.1.15',
  'Mobile/15E148',
]) {
  test(`iPhone selects the WebM alternative before probing decoding: ${browser}`, () => {
    let probes = 0;
    assert.equal(
      canUseAlphaWebm({
        userAgent: `${iphone} ${browser}`,
        platform: 'iPhone',
        maxTouchPoints: 5,
        canPlayType: () => {
          probes += 1;
          return 'probably';
        },
      }),
      false,
    );
    assert.equal(probes, 0);
  });
}

test('iPad and desktop-mode iPad select the WebM alternative, including desktop Chrome UA', () => {
  for (const userAgent of [
    'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) CriOS/130.0 Safari/604.1',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/18.0 Safari/605.1.15',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Chrome/130.0 Safari/537.36',
  ]) {
    assert.equal(
      canUseAlphaWebm({
        userAgent,
        platform: 'MacIntel',
        maxTouchPoints: 5,
        canPlayType: () => 'probably',
      }),
      false,
    );
  }
});

test('desktop Chrome, Android Chrome and Firefox retain supported WebM', () => {
  for (const userAgent of [
    'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Chrome/130.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0) Firefox/130.0',
  ]) {
    assert.equal(
      canUseAlphaWebm({
        userAgent,
        maxTouchPoints: 0,
        canPlayType: () => 'probably',
      }),
      true,
    );
  }
});

test('macOS Safari selects the WebM alternative', () => {
  assert.equal(
    canUseAlphaWebm({
      userAgent: 'Mozilla/5.0 (Macintosh) Version/18.0 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 0,
      canPlayType: () => 'probably',
    }),
    false,
  );
});

test('unsupported, unavailable and failed video probes select the WebM alternative', () => {
  assert.equal(canUseAlphaWebm(), false);
  assert.equal(canUseAlphaWebm({ canPlayType: () => '' }), false);
  assert.equal(
    canUseAlphaWebm({
      canPlayType: () => {
        throw new Error('unavailable');
      },
    }),
    false,
  );
});
