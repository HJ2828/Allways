import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getDashboardVersion } from './dashboardConfig.js';

test('가짜 데이터 모드의 버전은 config/config.json 의 version 과 같음', async () => {
  const file = new URL('../../../config/config.json', import.meta.url);
  const { version } = JSON.parse(readFileSync(file, 'utf-8'));
  assert.equal(await getDashboardVersion(), version);
});
