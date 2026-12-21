import { checkout } from '../../src/data/fundraising/checkout.js';
import { settlementWriter } from './settlement.js';

// Private operator or scheduled-job entry only. The caller owns authentication
// of the source. Do not export an HTTP handler for these normalized records.
export async function reconcileReport(env, rows) {
  const write = settlementWriter(env, checkout);
  if (!write) return 'disabled';
  let any = false;
  try {
    for await (const row of rows) {
      const outcome = await write(row);
      if (!['stored','duplicate','excluded','reduced'].includes(outcome)) return outcome;
      any = true;
    }
  } catch {
    return 'unavailable';
  }
  return any ? 'complete' : 'empty';
}
