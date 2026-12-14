import { reportRhythm } from '../mocks/summary.js';
import { respond } from './respond.js';
import { areWalkRecordsCleared } from './walk.js';

/** @returns {Promise<import('./types.js').ReportRhythmSlot[]>} */
export function getReportRhythm() {
  return respond(areWalkRecordsCleared() ? [] : reportRhythm);
}
