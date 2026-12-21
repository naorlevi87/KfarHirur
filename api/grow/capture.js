// api/grow/capture.js
// Temporary: records Grow's server notification exactly as received (method,
// query, headers, raw body) for the ILS 1 test payment, then replies 200.
// No parsing or validation on purpose — the goal is to learn the real format.
// Remove together with the 20261221170000_grow_capture migration after the test.

import process from 'node:process';
import { Buffer } from 'node:buffer';

export const config = { api: { bodyParser: false }, maxDuration: 10 };

const MAX_BODY = 32768;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) break;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').slice(0, MAX_BODY);
}

export default async function capture(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  const origin = process.env.VITE_SUPABASE_URL;
  const apiKey = process.env.VITE_SUPABASE_ANON_KEY;

  let body = '';
  try { body = await readBody(req); } catch { /* keep whatever arrived */ }

  const url = new URL(req.url, 'http://local');
  if (origin && apiKey) {
    try {
      await fetch(new URL('/rest/v1/rpc/kh_grow_capture_v1', origin), {
        method: 'POST',
        headers: { apikey: apiKey, Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          p_method: req.method,
          p_query: url.search,
          p_content_type: req.headers['content-type'] ?? null,
          p_headers: req.headers,
          p_body: body,
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch { /* never fail the sender because of our storage */ }
  }

  // Always acknowledge so Grow doesn't treat the test as a failed delivery.
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: true }));
}
