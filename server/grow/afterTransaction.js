import { Buffer } from 'node:buffer';
import { createHash, timingSafeEqual } from 'node:crypto';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { bindingFor, settledId, settlementWriter } from './settlement.js';
import { checkFormat } from './checkFormat.js';
import { hookCheck } from './hookCheck.js';

const route = '/api/grow/after-transaction';
const account = 'grow-account-hook';
const page = 'joz-crowdfunding-v2';
const sha256 = text => createHash('sha256').update(text,'utf8').digest();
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

// Grow generates the subscription UUID. It identifies the hook, not the caller.
function validSubscription(value) {
  return typeof value === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}

function matchesSubscription(value,digest) {
  return validSubscription(value) && timingSafeEqual(sha256(value.toLowerCase()),digest);
}

// Length/format cannot establish entropy. Provision only a newly generated,
// independent random credential with confirmed provider-side confidentiality.
function secretFormat(value) {
  if (typeof value !== 'string' || value.length > 64 || new Set(value).size < 9) return false;
  const hex = /^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{64})$/.test(value);
  const base64url = /^[a-zA-Z0-9_-]{43}$/.test(value) &&
    Buffer.from(value,'base64url').toString('base64url') === value;
  return hex || base64url;
}

function matchesSecret(value,digest) {
  return secretFormat(value) && timingSafeEqual(sha256(value),digest);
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
  if (!data) return null;
  const knownHook = matchesSubscription(data.webhookKey, config.uuidDigest);
  const authenticated = matchesSecret(data.identifyParam, config.paramDigest);
  if (!knownHook || !authenticated ||
      data.identifyParam.toLowerCase() === data.webhookKey.replaceAll('-','').toLowerCase() ||
      data.paymentDesc !== 'גיוס המונים' ||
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
  if (!validDay(day) || day > dayInIsrael.format(Date.now())) return null;
  // The dedicated subscription must guarantee approved ILS charges only.
  // Use the identical prehash as private trial provisioning. The ledger writer
  // keys this digest again, so neither a raw code nor its SHA-256 reaches the DB.
  return {account,page,transaction:sha256(data.transactionCode).toString('hex'),date:day,
    currency:'ILS',netAgorot:Number(minor),state:'paid',test:false};
}

function configuration(env) {
  const uuid = env.GROW_HOOK_UUID_SHA256;
  const param = env.GROW_HOOK_IDENTIFY_SHA256;
  // Explicit approval of both the event semantics and the privacy of the
  // configured parameter. The previous single-secret mode cannot opt in.
  if (env.GROW_AFTER_TRANSACTION !== 'approved-ils-v2' ||
      env.GROW_HOOK_PARAM_PRIVATE !== 'confirmed' ||
      ![uuid,param].every(s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)) ||
      uuid === param || env.GROW_HOOK_START_DAY || env.GROW_HOOK_KEY_SHA256 ||
      env.GROW_REPORT_PUBLIC_KEY || env.GROW_VERIFIED_SCOPE) return null;
  const binding = bindingFor(env.GROW_MATCH_KEY,account,page,checkout);
  const write = binding && settlementWriter({...env,GROW_VERIFIED_SCOPE:binding},checkout);
  if (!write) return null;
  const paramDigest = Buffer.from(param,'hex');
  if (matchesSecret(env.GROW_MATCH_KEY,paramDigest) || matchesSecret(env.GROW_WRITER_KEY,paramDigest)) return null;
  return {uuidDigest:Buffer.from(uuid,'hex'),paramDigest,write};
}

// A sample is never authentication. Only compare these fingerprints after
// checking the merchant record independently. No body or payer fields leave here.
function trialFacts({data,extra,flat,profile},env) {
  if (!data) return {profile};
  const id=data.identifyParam;
  const param=secretFormat(id) && id.toLowerCase()!==data.webhookKey.replaceAll('-','').toLowerCase()
    && id!==env.GROW_WRITER_KEY && id!==env.GROW_MATCH_KEY ? sha256(id).toString('hex') : null;
  const binding=bindingFor(env.GROW_MATCH_KEY,account,page,checkout);
  return {
    profile,tx:settledId(env.GROW_MATCH_KEY,binding,sha256(String(data.transactionCode)).toString('hex')),
    uuid:sha256(data.webhookKey.toLowerCase()).toString('hex'),param,present:!!id,extra,
    shape:!extra && flat,
  };
}

async function observeOnce(req,check,env) {
  if (!check || !['GET','POST'].includes(req.method)) return 404;
  const state=await check('state');
  if (state==='closed') return 404;
  if (state!=='open' && state!=='listening') return 503;
  if (req.method==='GET') return 200;
  const parsed=await checkFormat(req,dayInIsrael.format(Date.now()),
    validSubscription,secretFormat,fields,methods);
  if (state==='listening') {
    const facts={profile:parsed.profile};
    if (parsed.delivery && validDay(parsed.delivery.date)) {
      const {data,minor,date}=parsed.delivery;
      const binding=bindingFor(env.GROW_MATCH_KEY,account,page,checkout);
      const tag=value=>settledId(env.GROW_MATCH_KEY,binding,sha256(value).toString('hex'));
      facts.tx=tag(String(data.transactionCode));
      facts.day=date;
      facts.minor=minor;
      const ref=String(data.asmachta??'').trim();
      if (/^[0-9]{1,40}$/.test(ref)) facts.ref=tag(['ref',date,minor,ref].join('|'));
      if (validSubscription(data.webhookKey)) facts.uuid=sha256(data.webhookKey.toLowerCase()).toString('hex');
      if (secretFormat(data.identifyParam)) facts.param=sha256(data.identifyParam).toString('hex');
    }
    const status=await check('delivery',facts);
    return ['queued','duplicate','inspected'].includes(status) ? 200 : 503;
  }
  const facts=trialFacts(parsed,env);
  const result=await check(facts.tx ? 'observe' : 'inspect',facts);
  return ['inspected','observed','closed'].includes(result) ? 200 : 503;
}

export function afterTransaction(env) {
  const config = configuration(env);
  const check = !config && hookCheck(env);
  return async (req,res) => {
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    const finish = status => { res.statusCode=status; res.end(); };
    if (req.headers.host !== 'www.kfarhirur.com' || req.url !== route) return finish(404);
    if (!config) {
      try { return finish(await observeOnce(req,check,env)); } catch { return finish(503); }
    }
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
