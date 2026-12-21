// api/grow/after-transaction.js
// Receives Grow's "update after transaction" account webhook
// ("כפר הירעור – מונה גיוס קבוע") and records fundraising
// donations (amount, date, transaction code only) for the progress counter.
// Payload format was confirmed with a real ILS 1 payment on 2026-12-21:
// JSON body with webhookKey, transactionCode, paymentSum, paymentDate, paymentDesc.
// The database checks the webhook key and keeps only the fundraising page.

import process from 'node:process';
import { Buffer } from 'node:buffer';

export const config = { api: { bodyParser: false }, maxDuration: 10 };

const MAX_BODY = 32768;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Grow sends JSON; the webhook can also be switched to form-style "Array" data.
function parse(raw, contentType = '') {
  if (contentType.includes('application/json')) return JSON.parse(raw);
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  return JSON.parse(raw);
}

// TEMPORARY (setup phase): keep the raw delivery in kh_grow_private.capture_log
// (capped at 20 rows) so the hook's real identifiers can be checked. Remove once
// the receiver is confirmed. Vercel-internal auth headers are never stored.
const DROP_HEADERS = ['x-vercel-oidc-token', 'x-vercel-proxy-signature', 'forwarded', 'cookie', 'authorization'];

async function captureRaw(origin, apiKey, req, raw) {
  const headers = Object.fromEntries(
    Object.entries(req.headers).filter(([k]) => !DROP_HEADERS.includes(k.toLowerCase())),
  );
  try {
    await fetch(new URL('/rest/v1/rpc/kh_grow_capture_v1', origin), {
      method: 'POST',
      headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_method: req.method,
        p_query: new URL(req.url, 'http://local').search,
        p_content_type: req.headers['content-type'] ?? null,
        p_headers: headers,
        p_body: raw,
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch { /* capture is best-effort; never block the donation */ }
}

function reply(res, status, result) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ result }));
}

export default async function growWebhook(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') return reply(res, 405, 'method_not_allowed');

  const origin = process.env.VITE_SUPABASE_URL;
  const apiKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!origin || !apiKey) return reply(res, 503, 'not_configured');

  let payload;
  try {
    const raw = await readBody(req);
    if (raw === null) return reply(res, 413, 'too_large');
    await captureRaw(origin, apiKey, req, raw);
    payload = parse(raw, req.headers['content-type']);
  } catch {
    return reply(res, 400, 'bad_body');
  }

  const amount = Number(String(payload?.paymentSum ?? '').replace(/,/g, ''));

  let result;
  try {
    const response = await fetch(new URL('/rest/v1/rpc/kh_grow_record_donation', origin), {
      method: 'POST',
      headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_webhook_key:      payload?.webhookKey ?? null,
        p_transaction_code: payload?.transactionCode ?? null,
        p_amount:           Number.isFinite(amount) ? amount : null,
        p_payment_date:     payload?.paymentDate ?? null,
        p_page_name:        payload?.paymentDesc ?? null,
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return reply(res, 503, 'storage_error');
    result = await response.json();
  } catch {
    // 5xx lets Grow retry if it does; nothing about the payload is logged.
    return reply(res, 503, 'storage_error');
  }

  if (result === 'unauthorized') return reply(res, 401, result);
  if (result === 'invalid') return reply(res, 422, result);
  // stored / duplicate / ignored (other Grow pages) are all a successful delivery.
  return reply(res, 200, result);
}
