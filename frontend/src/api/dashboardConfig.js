import { dashboardConfigVersion } from '../mocks/dashboardConfig.js';
import { apiRequest, liveApiEnabled } from './transport.js';

let cached = null;

/**
 * CSV의 dashboard_version 열에 넣을 기준값 버전.
 * 서버 모드: GET /api/config 의 version / 가짜 데이터 모드: config/config.json 의 version.
 * 서버에서 못 받으면 'unknown'을 돌려줍니다(기록은 멈추지 않습니다).
 * @returns {Promise<string>}
 */
export async function getDashboardVersion() {
  if (!liveApiEnabled) return dashboardConfigVersion;
  if (cached) return cached;
  try {
    const body = await apiRequest('config');
    if (typeof body?.version === 'string' && body.version)
      cached = body.version;
  } catch {
    // 아래에서 'unknown'으로 처리합니다.
  }
  return cached ?? 'unknown';
}
