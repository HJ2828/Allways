import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestMode, TEST_MODE_KEY } from './testMode.js';

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
};

test('기본값은 꺼짐, 켜면 저장되어 새로고침(새 인스턴스) 뒤에도 유지', () => {
  const storage = memoryStorage();
  const a = createTestMode(storage);
  assert.equal(a.isOn(), false);
  let calls = 0;
  a.subscribe(() => calls++);
  a.set(true);
  assert.equal(a.isOn(), true);
  assert.equal(storage.getItem(TEST_MODE_KEY), '1');
  assert.equal(calls, 1);
  assert.equal(createTestMode(storage).isOn(), true);
  a.set(false);
  assert.equal(createTestMode(storage).isOn(), false);
});
