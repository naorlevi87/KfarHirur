import { createHmac, randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { Readable } from 'node:stream';
import { pageId, readPendingDelivery, readReviewDelivery } from './schema.js';

// Only a trusted operator with the same private key and a known transaction
// number can look up the corresponding pending group. Never expose as a route.
function tag(secret, purpose, value) {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['grow-v1', pageId, purpose, value]))
    .digest('hex');
}

export function transactionTag(secret, id) {
  return tag(secret, 'tx', id);
}

export async function pendingRecord(req, secret) {
  const { report, identity } = await readPendingDelivery(req);
  // Stable through object ordering, encoding, and changes to customer data.
  // Preserve different statuses, amounts and event types as separate candidates.
  const facts = Object.keys(identity).sort().map(key => {
    let value = identity[key];
    if (['sum', 'paymentSum'].includes(key) && /^-?\d+\.\d+$/.test(value)) {
      value = value.replace(/0+$/, '').replace(/\.$/, '');
    }
    return [key, value];
  });
  return {
    page: Number(pageId),
    transaction: transactionTag(secret, identity.transactionId),
    event: tag(secret, 'event', facts),
    fields: report.fields,
    signatureHint: report.signatureHeaderPresent === true,
  };
}

const keyPattern = /^[a-f0-9]{64}$/;

// A different domain from the page-bound tags. Neither the row nor the
// digest input contains a page assignment. Only keyed tags leave this function.
export async function reviewRecord(req, secret) {
  const { transaction, reference, day, minor, facts } = await readReviewDelivery(req);
  const stamp = (purpose, value) => createHmac('sha256', secret)
    .update(JSON.stringify(['grow-review-v1', purpose, value, day, minor]))
    .digest('hex');
  return {
    tx: stamp('tx', transaction),
    ref: reference ? stamp('ref', reference) : null,
    event: stamp('event', [transaction, reference, ...facts]),
  };
}

function writer(env, mode) {
  const key = env.GROW_WRITER_KEY;
  const apiKey = env.VITE_SUPABASE_ANON_KEY;
  const origin = env.VITE_SUPABASE_URL;
  if (!keyPattern.test(key ?? '') || !keyPattern.test(env.GROW_MATCH_KEY ?? '') ||
      !apiKey || !/^https:\/\/[a-z0-9]{20}\.supabase\.co\/?$/.test(origin ?? '')) return {};
  const review = mode === 'page-review' || mode === 'check-page-review';
  const url = new URL(review ? '/rest/v1/rpc/kh_grow_review_v1' : '/rest/v1/rpc/kh_grow_receive_v1', origin);
  return {
    secret: Buffer.from(env.GROW_MATCH_KEY, 'hex'),
    review,
    async write(row) {
      const aud = review ? 'kh-grow-page-review-v2' : 'kh-grow-v1';
      const message = JSON.stringify({ ...row, page: Number(pageId), aud, mode, iat: Math.floor(Date.now() / 1000) });
      const mac = createHmac('sha256', key).update(message).digest('hex');
      const response = await fetch(url, {
        method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5500),
        headers: { apikey: apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, mac }),
      });
      if (!response.ok) return 'unavailable';
      return response.json();
    },
  };
}

export function configuredInbox(env) {
  if (env.VERCEL_ENV !== 'production' || !['pending-v1','page-review-v2'].includes(env.GROW_PENDING_INGEST)) return null;
  if (env.GROW_DIAGNOSTIC_WINDOW) return {};
  return writer(env, env.GROW_PENDING_INGEST === 'page-review-v2' ? 'page-review' : 'pending');
}

// Only accepts a fixed server-generated example. No caller-supplied fields.
// Database rolls back both test writes before persisting a readiness timestamp.
export async function checkWriter(env) {
  if (env.VERCEL_ENV !== 'production' || env.GROW_PENDING_INGEST || env.GROW_DIAGNOSTIC_WINDOW) return false;
  const inbox = writer(env, 'check');
  if (!inbox.write) return false;
  const input = Readable.from([Buffer.from(JSON.stringify({
    paymentLinkId: pageId, transactionId: '99999999999999999999', statusCode: 'qa-' + randomUUID(),
  }))]);
  input.headers = { 'content-type': 'application/json' };
  return await inbox.write(await pendingRecord(input, inbox.secret)) === 'checked';
}

// Deployment-side check only. No network listener, user input or real charge.
export async function checkPageReview(env) {
  if (env.VERCEL_ENV !== 'production' || env.GROW_PENDING_INGEST || env.GROW_DIAGNOSTIC_WINDOW) return false;
  const inbox = writer(env, 'check-page-review');
  if (!inbox.write) return false;
  const input = Readable.from([Buffer.from(JSON.stringify({ data: {
    paymentLinkId: pageId, paymentLinkProcessId:'11', transactionId:'99999999999999999999',
    sum:'1.00', currency:'ILS', asmachta:'000012', paymentDate:'02/01/2000', eventType:randomUUID(),
  } }))]);
  input.headers = { 'content-type': 'application/json' };
  return await inbox.write(await reviewRecord(input,inbox.secret)) === 'checked';
}

export function createReceiver(fallback, inbox) {
  if (!inbox) return fallback;
  let bucket = -1;
  let requests = 0;
  return async function receive(req, res) {
    if (req.method !== 'POST') return fallback(req, res);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    function finish(status) {
      res.statusCode = status;
      res.end(JSON.stringify({ received: status === 200, verified: false, counted: false }));
    }
    if (req.headers.host !== 'www.kfarhirur.com' || req.url !== '/api/grow/fundraising') return finish(404);
    if (!inbox.write) return finish(503);
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== bucket) { bucket = minute; requests = 0; }
    if (++requests > 60) return finish(429);
    let row;
    try {
      row = await (inbox.review ? reviewRecord : pendingRecord)(req, inbox.secret);
    } catch (err) {
      return finish([400, 413, 415, 422].includes(err.code) ? err.code : 503);
    }
    try {
      const outcome = await inbox.write(row);
      return finish(outcome === 'stored' || outcome === 'duplicate' ? 200 : 503);
    } catch {
      // Never echo or log the request, driver exception or connection details.
      return finish(503);
    }
  };
}
