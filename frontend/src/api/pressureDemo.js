import { pressureDemo } from '../mocks/pressureDemo.js';
import { respond } from './respond.js';

/** @returns {Promise<import('./types.js').PressureDemo>} */
export function getPressureDemo() {
  return respond(pressureDemo);
}
