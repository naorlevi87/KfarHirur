// Runs outside the website with a dedicated signing key. No Supabase or
// website credentials. Input must be independently authenticated first.
import { sign } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { destination, project } from './pageReport.js';

export async function sendPageReport(profile, rows, key, post=fetch) {
  if (profile?.checkout !== checkout || key?.type !== 'private' ||
      key.asymmetricKeyType !== 'ed25519') return 'disabled';
  const entries = new Map();
  try {
    for await (const row of rows) {
      if (!project(row,0) || row.account !== profile.account || row.page !== profile.page ||
          entries.has(row.transaction) || entries.size >= 10000) return 'invalid';
      entries.set(row.transaction,{...row});
    }
    if (!entries.size) return 'empty';
    for (const row of entries.values()) {
      const body = project(row,Math.floor(Date.now()/1000));
      const signature = sign(null,Buffer.from(body),key).toString('base64url');
      const res = await post(destination,{
        method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
        headers:{'content-type':'application/json','x-kh-report-signature':signature},body,
      });
      if (res.status !== 204) return 'incomplete';
    }
    return 'complete';
  } catch { return 'incomplete'; }
}
