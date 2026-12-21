import process from 'node:process';
import { createHash } from 'node:crypto';
import { checkWriter } from '../../server/grow/inbox.js';

export const config = { api: {bodyParser: false}, maxDuration: 10 };
export default async function readiness(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const auth = req.headers.authorization ?? '';
  if (req.method !== 'POST' || req.headers.host !== 'www.kfarhirur.com' ||
      req.url !== '/api/grow/ready' || Date.now() >= 1797863286000 ||
      !/^Bearer [a-f0-9]{64}$/.test(auth) ||
      createHash('sha256').update(auth.slice(7)).digest('hex') !== '5824a0e5f9d68620ad93d1a026d93c50325c56f484f85b84c129eaa01043203c') {
    res.statusCode = 404;
    return res.end();
  }
  let ok = false;
  try { ok = await checkWriter(process.env); } catch { /* No request or exception logging. */ }
  res.statusCode = ok ? 200 : 503;
  res.end(JSON.stringify({ checked: ok }));
}
