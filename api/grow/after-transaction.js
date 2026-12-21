// api/grow/after-transaction.js
// Receives Grow's "update after transaction" account webhook
// ("כפר הירעור – מונה גיוס קבוע") and records fundraising donations for the
// page counter and the admin donor list: amount, date, transaction code and the
// donor's name, phone and email. Card data and IP are never stored.
// Payload format was confirmed with real ILS 1 payments on 2026-12-21.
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
        p_full_name:        payload?.fullName ?? null,
        p_phone:            payload?.payerPhone ?? null,
        p_email:            payload?.payerEmail ?? null,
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
