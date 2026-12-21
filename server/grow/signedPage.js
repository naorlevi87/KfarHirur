import { Buffer } from 'node:buffer';
import { createPublicKey, verify } from 'node:crypto';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { destination, maxBytes, unpack } from './pageReport.js';
import { settlementWriter } from './settlement.js';

function verificationKey(encoded) {
  if (typeof encoded !== 'string' || !/^[a-zA-Z0-9+/]{59}=$/.test(encoded)) return null;
  try {
    const key = createPublicKey({key:Buffer.from(encoded,'base64'),format:'der',type:'spki'});
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch { return null; }
}

// An isolated server-to-server route for our own authenticated import job.
// No fallback to an unsigned Grow notification, legacy inbox or diagnostics.
export function pageReportHandler(env) {
  const key = verificationKey(env.GROW_REPORT_PUBLIC_KEY);
  const write = key && settlementWriter(env,checkout);
  const target = new URL(destination);
  return async (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    const finish = status => { res.statusCode=status; res.end(); };
    if (!write || req.headers.host !== target.host || req.url !== target.pathname) return finish(404);
    if (req.method !== 'POST') return finish(405);
    const header = req.headers['x-kh-report-signature'];
    if (typeof header !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(header)) return finish(403);
    if (req.headers['content-type'] !== 'application/json' || req.headers['content-encoding']) return finish(415);
    if (Number(req.headers['content-length']) > maxBytes) return finish(413);
    let row;
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        bytes += chunk.length;
        if (bytes > maxBytes) return finish(413);
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks);
      if (!verify(null,raw,key,Buffer.from(header,'base64url'))) return finish(403);
      row = unpack(new TextDecoder('utf-8',{fatal:true}).decode(raw),Math.floor(Date.now()/1000));
    } catch { return finish(400); }
    if (!row) return finish(422);
    try {
      const result = await write(row);
      if (['stored','duplicate','reduced','excluded'].includes(result)) return finish(204);
      return finish(result === 'conflict' ? 409 : result === 'rejected' ? 422 : 503);
    } catch { return finish(503); }
  };
}
