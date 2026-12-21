import { createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';
import postgres from 'postgres';
import { pageId, readPendingDelivery } from './schema.js';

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

function storage(url) {
  const config = new URL(url);
  if (!['postgresql:', 'postgres:'].includes(config.protocol) ||
      !/^kh_grow_ingest(?:\.[a-z0-9]+)?$/.test(config.username) ||
      !config.password || config.search || config.hash) throw Error('Invalid inbox configuration');
  const sql = postgres(url, {
    max: 2, prepare: false, ssl: 'verify-full', connect_timeout: 3,
    idle_timeout: 10, debug: false, onnotice() {},
  });
  return async row => {
    // postgres.js resolves begin() only after the COMMIT reply.
    return sql.begin(async tx => {
      await tx`set local synchronous_commit = on`;
      await tx`set local statement_timeout = '2500ms'`;
      const [result] = await tx`
        select kh_grow_private.enqueue(
          ${row.page}::integer, ${row.transaction}::text, ${row.event}::text,
          ${row.fields}::text[], ${row.signatureHint}::boolean
        ) as outcome`;
      return result?.outcome;
    });
  };
}

export function configuredInbox(env) {
  if (env.VERCEL_ENV !== 'production' || env.GROW_PENDING_INGEST !== 'pending-v1') return null;
  // A partial configuration must not fall back to diagnostics or an in-memory ack.
  try {
    if (env.GROW_DIAGNOSTIC_WINDOW || !/^[a-f0-9]{64}$/.test(env.GROW_MATCH_KEY ?? '')) return {};
    return {
      secret: Buffer.from(env.GROW_MATCH_KEY, 'hex'),
      write: storage(env.GROW_INBOX_DATABASE_URL),
    };
  } catch {
    return {};
  }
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
      row = await pendingRecord(req, inbox.secret);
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
