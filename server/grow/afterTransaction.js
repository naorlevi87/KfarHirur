import { Buffer } from 'node:buffer';
import { createHash, timingSafeEqual } from 'node:crypto';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { bindingFor, settlementWriter } from './settlement.js';

const route = '/api/grow/after-transaction';
const account = 'grow-account-hook';
const maxBytes = 16384;
const dayInIsrael = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Jerusalem', year:'numeric', month:'2-digit', day:'2-digit',
});
const fields = new Set([
  'webhookKey','identifyParam','transactionCode','paymentSum','paymentDate',
  'paymentDesc','paymentSource','paymentType','currency','currencyCode','transactionType',
  // Known incidental fields may be present. None are copied to the ledger.
  'paymentsNum','allPaymentNum','firstPaymentSum','periodicalPaymentSum','asmachta',
  'fullName','payerPhone','payerEmail','cardSuffix','cardBrand','cardType',
]);
const methods = new Set(['אשראי','Bit','PayBox','Gpay','Google Pay','Apple Pay','העברה בנקאית']);

function validDay(day) {
  if (typeof day !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(day)) return false;
  const ms = Date.parse(day);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === day;
}

// Length/format cannot establish entropy. Provision only a newly generated,
// independent random credential with confirmed provider-side confidentiality.
function matchesSecret(value, digest) {
  if (typeof value !== 'string' || new Set(value).size < 9) return false;
  const hex = /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{64})$/.test(value);
  const base64url = /^[a-zA-Z0-9_-]{43}$/.test(value) &&
    Buffer.from(value,'base64url').toString('base64url') === value;
  return (hex || base64url) &&
    timingSafeEqual(createHash('sha256').update(value,'utf8').digest(),digest);
}

async function readFlatJson(req) {
  const mime = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
  if (mime !== 'application/json' || req.headers['content-encoding'] ||
      Number(req.headers['content-length']) > maxBytes) return null;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    if ((bytes += chunk.length) > maxBytes) return null;
    chunks.push(chunk);
  }
  const text = new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
  const data = JSON.parse(text);
  if (!data || Array.isArray(data) || typeof data !== 'object') return null;
  // Only the observed flat schema. Count actual member separators outside
  // strings so JSON.parse cannot silently collapse even escaped duplicate keys.
  const keys = Object.keys(data);
  const outside = text.replace(/"(?:[^"\\]|\\.)*"/g,'');
  if (outside.split(':').length !== keys.length + 1 ||
      keys.some(k => !fields.has(k) || (data[k] !== null && typeof data[k] === 'object'))) return null;
  return data;
}

function paidRow(data, config) {
  if (!data || !matchesSecret(data.webhookKey,config.digest) ||
      !Object.hasOwn(data,'identifyParam') || data.paymentDesc !== 'גיוס המונים' ||
      data.paymentSource !== 'Payment Links' || data.paymentType !== 'רגיל' ||
      typeof data.transactionCode !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(data.transactionCode) ||
      ('transactionType' in data && !methods.has(data.transactionType))) return null;
  for (const field of ['currency','currencyCode']) {
    if (field in data && !['ILS','376',376].includes(data[field])) return null;
  }
  const parts = typeof data.paymentSum === 'string' &&
    /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(data.paymentSum);
  const date = typeof data.paymentDate === 'string' &&
    /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(data.paymentDate);
  if (!parts || !date) return null;
  const minor = BigInt(parts[1])*100n + BigInt((parts[2] ?? '').padEnd(2,'0'));
  if (minor <= 0n || minor > 999999999999n) return null;
  const day = '20'+date[3]+'-'+date[2]+'-'+date[1];
  if (!validDay(day) || day < config.start || day > dayInIsrael.format(Date.now())) return null;
  // The dedicated subscription must guarantee approved ILS charges only.
  // Internal scope labels never come from the caller. Date is the provider's
  // original payment day, not the receipt day. Do not retain identifyParam.
  return {account,page:config.page,transaction:data.transactionCode,date:day,
    currency:'ILS',netAgorot:Number(minor),state:'paid',test:false};
}

function configuration(env) {
  const start = env.GROW_HOOK_START_DAY;
  const hash = env.GROW_HOOK_KEY_SHA256;
  if (env.GROW_AFTER_TRANSACTION !== 'approved-ils-v1' || !validDay(start) ||
      typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash) ||
      env.GROW_REPORT_PUBLIC_KEY || env.GROW_VERIFIED_SCOPE) return null;
  const page = 'joz-crowdfunding-'+start;
  const binding = bindingFor(env.GROW_MATCH_KEY,account,page,checkout);
  const write = binding && settlementWriter({...env,GROW_VERIFIED_SCOPE:binding},checkout);
  if (!write) return null;
  const digest = Buffer.from(hash,'hex');
  if (matchesSecret(env.GROW_MATCH_KEY,digest) || matchesSecret(env.GROW_WRITER_KEY,digest)) return null;
  return {start,page,digest,write};
}

export function afterTransaction(env) {
  const config = configuration(env);
  return async (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    const finish = status => { res.statusCode=status; res.end(); };
    if (!config || req.headers.host !== 'www.kfarhirur.com' || req.url !== route) return finish(404);
    if (req.method !== 'POST') return finish(405);
    let row;
    try {
      row = paidRow(await readFlatJson(req),config);
    } catch { return finish(200); }
    // All discards, including other business activity and refunds without an
    // original reference, are silent. Never log input or exception objects.
    if (!row) return finish(200);
    try {
      const result = await config.write(row);
      return finish(['stored','duplicate','excluded','conflict'].includes(result) ? 200 : 503);
    } catch { return finish(503); }
  };
}
