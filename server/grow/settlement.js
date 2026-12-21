// Private boundary. Call only with a final row read from an authenticated,
// page-filtered source. Never map req.body or the review inbox into this API.
import { createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';

const key = /^[a-f0-9]{64}$/;
const id = /^[A-Za-z0-9_-]{1,80}$/;
const allowed = new Set(['account','page','transaction','date','netAgorot','currency','state','test']);
const tag = (secret, parts) => createHmac('sha256', Buffer.from(secret,'hex'))
  .update(JSON.stringify(['kh-settled-v1', ...parts])).digest('hex');

export function bindingFor(secret, account, page, checkout) {
  if (!key.test(secret ?? '') || typeof account !== 'string' || !id.test(account) ||
      typeof page !== 'string' || !id.test(page) || typeof checkout !== 'string' ||
      !/^https:\/\/pay\.grow\.link\/[A-Za-z0-9_-]{1,200}$/.test(checkout)) return null;
  return tag(secret, ['scope',account,page,checkout]);
}

export function settledId(secret, binding, transaction) {
  if (!key.test(secret ?? '') || !key.test(binding ?? '') ||
      typeof transaction !== 'string' || !id.test(transaction)) return null;
  return tag(secret, ['transaction',binding,transaction]);
}

// Amount is the remaining balance, not a refund delta. Reversals use the
// original transaction identifier and payment day, even if notified later.
export function normalizeSettlement(row) {
  if (!row || typeof row !== 'object' || Object.keys(row).some(k => !allowed.has(k)) ||
      !['account','page','transaction'].every(k => typeof row[k] === 'string' && id.test(row[k])) ||
      row.currency !== 'ILS' || row.test !== false ||
      typeof row.date !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date)) || new Date(row.date).toISOString().slice(0,10) !== row.date ||
      !Number.isSafeInteger(row.netAgorot) || row.netAgorot < 0 || row.netAgorot > 999999999999 ||
      !['paid','partial-refund','reversed'].includes(row.state) ||
      (row.state === 'reversed') !== (row.netAgorot === 0)) return null;
  return {day:row.date,minor:row.netAgorot,state:row.state};
}

export function settlementWriter(env, checkout) {
  const { GROW_WRITER_KEY:writer, GROW_MATCH_KEY:secret, GROW_VERIFIED_SCOPE:binding,
    VITE_SUPABASE_URL:url, VITE_SUPABASE_ANON_KEY:apiKey } = env;
  if (env.VERCEL_ENV !== 'production' || env.GROW_PENDING_INGEST || env.GROW_DIAGNOSTIC_WINDOW ||
      !key.test(binding ?? '') || !key.test(secret ?? '') || !key.test(writer ?? '') || writer === secret ||
      !apiKey || !/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(url ?? '')) return null;
  const rpc = new URL('/rest/v1/rpc/kh_grow_settle_v1',url);
  return async row => {
    const facts = normalizeSettlement(row);
    if (!facts || bindingFor(secret,row.account,row.page,checkout) !== binding) return 'rejected';
    facts.tx = settledId(secret,binding,row.transaction);
    const message = JSON.stringify({aud:'kh-settled-v1',binding,...facts,iat:Math.floor(Date.now()/1000)});
    const mac = createHmac('sha256',writer).update(message).digest('hex');
    try {
      const res = await fetch(rpc,{method:'POST',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(5000),headers:{apikey:apiKey,'Content-Type':'application/json'},
        body:JSON.stringify({message,mac})});
      if (!res.ok) return 'unavailable';
      const result = await res.json();
      return ['stored','duplicate','reduced','excluded','conflict','disabled'].includes(result)
        ? result : 'unavailable';
    } catch { return 'unavailable'; }
  };
}
