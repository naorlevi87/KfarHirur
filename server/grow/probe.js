import { createHash } from 'node:crypto';
import { inspectDelivery } from './schema.js';

const minute = 60_000;
const maxDuration = 10 * minute;
const host = 'www.kfarhirur.com';
const digest = value => createHash('sha256').update(value).digest('hex');

function headers(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

// Neither the URL nor any field in a delivery authorizes an observation.
// One server-configured time bound and operator digest per window. No ledger.
export function createProbe({ window, cache, now = Date.now }) {
  let bucket = -1;
  let requests = 0;
  const id = window?.operatorDigest;
  const configured = typeof id === 'string' && /^[a-f0-9]{64}$/.test(id)
    && ['synthetic', 'observed'].includes(window.mode)
    && Number.isSafeInteger(window.from) && Number.isSafeInteger(window.until)
    && window.until > window.from && window.until - window.from <= maxDuration;
  const open = () => configured && now() >= window.from && now() < window.until;
  const ttl = () => ({ ttl: Math.max(1, Math.floor((window.until - now()) / 1000)), name: '' });
  const active = async store => open() && await store.get(id) === 'active' && open();
  const reportKey = id + ':report';
  const budgetKey = id + ':budget';

  async function control(req, res) {
    headers(res);
    const send = (code, payload = { received: false }) => {
      res.statusCode = code;
      res.end(JSON.stringify({ ...payload, counted: false, verified: false }));
    };
    if (req.headers.host !== host) return send(404);
    // Retire all old delivery URLs, including those with a window marker.
    if (req.method === 'POST' || !open()) return send(410);
    if (!['GET', 'PUT', 'DELETE'].includes(req.method)) return send(405);
    const auth = req.headers.authorization || '';
    if (!/^Bearer [a-f0-9]{64}$/.test(auth) || digest(auth.slice(7)) !== id) return send(403);
    try {
      const store = cache();
      if (req.method === 'PUT') {
        if (await store.get(id) != null) return send(409);
        if (!open()) return send(410);
        await store.set(id, 'active', ttl());
        return await active(store) ? send(200, { active: true }) : send(503);
      }
      if (req.method === 'DELETE') {
        await store.set(id, 'revoked', ttl());
        await store.delete(reportKey);
        await store.delete(budgetKey);
        return await store.get(id) === 'revoked' ? send(200, { active: false }) : send(503);
      }
      if (!await active(store)) return send(410);
      const report = await store.get(reportKey);
      // The existing rate limit can tell the operator a request reached us,
      // even when the envelope was unrecognizable. Never expose counts or reasons.
      const requestSeen = !!report || (await store.get(budgetKey)) > 0;
      return await active(store) ? send(200, { requestSeen, report: report ?? null }) : send(410);
    } catch {
      return send(503);
    }
  }

  async function observe(req) {
    if (!open() || req.headers.host !== host || req.url !== '/api/grow/fundraising') return;
    if (window.mode === 'synthetic' && req.headers['x-kh-simulation'] !== '1') return;
    const current = Math.floor(now() / minute);
    if (bucket !== current) { bucket = current; requests = 0; }
    if (++requests > 24) return;
    const store = cache();
    if (!await active(store)) return;
    // Best effort across replicas. A later retry should not replace the first sample.
    const used = (await store.get(budgetKey)) ?? 0;
    if (used >= 10 || await store.get(reportKey)) return;
    await store.set(budgetKey, used + 1, ttl());
    if (!await active(store)) return;
    const schema = await inspectDelivery(req);
    if (!await active(store) || await store.get(reportKey)) return;
    await store.set(reportKey, { received: true, ...schema }, ttl());
    if (!await active(store)) await store.delete(reportKey);
  }

  async function fundraising(req, res) {
    headers(res);
    res.setHeader('Allow', 'GET, HEAD, POST');
    const health = req.method === 'GET' || req.method === 'HEAD';
    const post = req.method === 'POST';
    // The public result never reveals the diagnostic state. Until Grow's
    // delivery/reconciliation contract is known, no POST gets an acknowledgement.
    if (post && open()) {
      try {
        await observe(req);
      } catch {
        // Parser and cache errors can contain private data. Never echo or log them.
      }
    }
    res.statusCode = health ? 200 : post ? 403 : 405;
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({
      acceptingPayments: false,
      counted: false,
      result: health ? 'disabled' : post ? 'unverified_delivery_rejected' : 'method_not_allowed',
    }));
  }

  return { control, fundraising };
}
