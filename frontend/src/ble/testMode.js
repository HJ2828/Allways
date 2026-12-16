// 시험 모드: 켜져 있는 동안 걸음을 서버로 올리지 않습니다 (세션도 만들지 않고, 대기열에 넣지도 않음).
// 인솔 연결·걸음 판정·화면 숫자·원시 CSV 저장은 그대로입니다. 상태는 브라우저에 저장해 새로고침 뒤에도 유지합니다.
export const TEST_MODE_KEY = 'allways.ble.testMode.v1';

export function createTestMode(storage = globalThis.localStorage) {
  const listeners = new Set();
  const read = () => {
    try {
      return storage?.getItem(TEST_MODE_KEY) === '1';
    } catch {
      return false;
    }
  };
  let on = read();
  const notify = () => {
    for (const fn of listeners) fn();
  };
  // 다른 탭에서 바꾼 값도 따라갑니다.
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('storage', (event) => {
      if (event.key === TEST_MODE_KEY || event.key === null) {
        on = read();
        notify();
      }
    });
  }
  return {
    isOn: () => on,
    set(value) {
      on = Boolean(value);
      try {
        if (on) storage?.setItem(TEST_MODE_KEY, '1');
        else storage?.removeItem(TEST_MODE_KEY);
      } catch {
        // 저장하지 못해도 이번 접속 동안은 유지됩니다.
      }
      notify();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export const testMode = createTestMode();
