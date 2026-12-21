// Private, page-bound projection protocol. This is not Grow's notifyUrl format.
// Sign ONLY inside a trusted process after verifying the report's provenance.
import { checkout } from '../../src/data/fundraising/checkout.js';
import { normalizeSettlement } from './settlement.js';

export const destination = 'https://www.kfarhirur.com/api/grow/page-report';
export const maxBytes = 1024;
export const maxAgeSeconds = 60;

// Use a fixed tuple so duplicate JSON names, mixed object shapes and numerical
// amounts with accidental decimal rounding cannot change the signed meaning.
export function project(row, now) {
  if (!normalizeSettlement(row)) return null;
  return JSON.stringify([destination,checkout,now,row.account,row.page,row.transaction,
    row.date,row.currency,row.netAgorot,row.state,row.test]);
}

export function unpack(body, now) {
  const values = JSON.parse(body);
  if (!Array.isArray(values) || values.length !== 11) return null;
  const [url,link,time,account,page,transaction,date,currency,netAgorot,state,test] = values;
  if (url !== destination || link !== checkout || !Number.isSafeInteger(time) ||
      time > now + 5 || time < now - maxAgeSeconds) return null;
  const row = {account,page,transaction,date,currency,netAgorot,state,test};
  return project(row,time) === body ? row : null;
}
