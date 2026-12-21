import { createHash } from 'node:crypto';
import { inspectDelivery, responseCode } from './schema.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const minute = 60_000;
const maxDuration = 10 * minute;

// The reference labels an observation only. Nothing here authorizes, identifies
// or counts a payment. Access never extends past the deployment's hard cutoff.
export function createProbe({ window, cache, now = Date.now }) {
  let bucket = -1;
  let requests = 0;
  const open = () => window && window.until > window.from && window.until - window.from <= maxDuration &&
    now() >= window.from && now() < window.until;
  const ttl = () => ({ttl:Math.max(1, Math.floor((window.until - now()) / 1000)), name:''});
  const id = window?.refDigest;
  const active = async store => open() && await store.get(id) === 'active' && open();
  return async function probe(req, res) {
    res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    const send = (code, payload = {received:false}) => {
      res.statusCode = code;
      res.end(JSON.stringify({...payload, counted:false, verified:false}));
    };
    if (req.headers.host !== 'www.kfarhirur.com') return send(404);
    if (!open()) return send(410);
    const {method, headers} = req;
    try {
      if (method !== 'POST') {
        if (!['GET','PUT','DELETE'].includes(method)) return send(405);
        const auth = headers.authorization || '';
        if (!/^Bearer [a-f0-9]{64}$/.test(auth) || digest(auth.slice(7)) !== window.operatorDigest) return send(403);
        const store = cache();
        if (method === 'PUT') {
          if (await store.get(id) != null) return send(409);
          await store.set(id, 'active', ttl());
          return await active(store) ? send(200, {active:true}) : send(503);
        }
        if (method === 'DELETE') {
          await store.set(id, 'revoked', ttl());
          await store.delete(id + ':report');
          return await store.get(id) === 'revoked' ? send(200,{active:false}) : send(503);
        }
        if (!await active(store)) return send(410);
        const report = await store.get(id + ':report');
        return await active(store) ? send(200,{report:report ?? null}) : send(410);
      }
      // Coarse per-instance ceiling, plus a short shared per-window budget.
      const current = Math.floor(now() / minute);
      if (bucket !== current) { bucket = current; requests = 0; }
      if (++requests > 24) return send(429);
      const query = new URL(req.url, 'https://www.kfarhirur.com').searchParams;
      const ref = query.get('ref');
      if (query.size !== 1 || !/^[a-f0-9]{48}$/.test(ref || '') || digest(ref) !== id) return send(404);
      if (window.mode === 'synthetic') {
        if (headers['x-kh-simulation'] !== '1') return send(403);
      } else if (window.mode !== 'observed') return send(410);
      const store = cache();
      if (!await active(store)) return send(410);
      const key = id + ':budget';
      const used = (await store.get(key)) ?? 0;
      if (used >= 10) return send(429);
      await store.set(key, used + 1, ttl());
      const schema = await inspectDelivery(req);
      if (!await active(store)) return send(410);
      const report = {received:true, ...schema};
      await store.set(id + ':report', report, ttl());
      if (!await active(store)) {
        await store.delete(id + ':report');
        return send(410);
      }
      if (!await store.get(id + ':report')) return send(503);
      return send(200,{received:true});
    } catch (error) {
      return send(responseCode(error));
    }
  };
}
