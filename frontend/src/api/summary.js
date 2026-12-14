import { reportRhythm } from '../mocks/summary.js';
import { respond } from './respond.js';
import { areWalkRecordsCleared } from './walk.js';
import { getServerComparison } from './analysisServer.js';
import { offsetDay } from './walkServer.js';
import { getParticipantContext } from './session.js';
import { liveApiEnabled } from './transport.js';

/** @returns {Promise<import('./types.js').ReportRhythmSlot[]>} */
export async function getReportRhythm(date, signal) {
  if (liveApiEnabled) {
    if (!date || getParticipantContext()?.participantType === 'visitor')
      return [];
    // 비교 응답은 이전 날 기록이 비어 있어도 요청 날짜의 시간대별 리듬을 제공합니다.
    const { after } = await getServerComparison(
      offsetDay(date, -1),
      date,
      signal,
    );
    return after.rhythm.filter(
      (slot) =>
        slot.fromHour >= 6 &&
        slot.fromHour < 22 &&
        slot.leftSec > 0 &&
        slot.rightSec > 0,
    );
  }
  return respond(areWalkRecordsCleared() ? [] : reportRhythm);
}
