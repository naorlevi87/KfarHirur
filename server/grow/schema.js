import { Buffer } from "node:buffer";
// Only these names may enter a diagnostic report or an inbox field list.
const allowed = [
  'transactionId', 'transactionCode', 'paymentLinkId', 'paymentLinkProcessId',
  'status', 'statusCode', 'paymentStatus', 'sum', 'paymentSum', 'currency',
  'currencyCode', 'transactionType', 'transactionTypeId', 'paymentType',
  'paymentDate', 'processId', 'eventType', 'originalTransactionId',
  'signature', 'hmac',
];
const limit = 16384;
export const pageId = '3228720';
// Normalized only in memory, for keyed matching and retry detection.
const identityFields = new Set([
  'transactionId', 'originalTransactionId', 'eventType', 'transactionType',
  'transactionTypeId', 'status', 'statusCode', 'paymentStatus',
  'sum', 'paymentSum', 'currency', 'currencyCode',
]);
class Rejection extends Error {
  constructor(code) { super('rejected'); this.code = code; }
}

// JSON.parse silently keeps the last repeated key. Inspect the original key
// tokens too, including escaped names and repeated data envelopes. Only run
// on valid JSON within the byte limit. Do not match keys inside string values.
function parseEnvelope(text, allowData, pending, review = false) {
  const value = JSON.parse(text);
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Rejection(400);
  const seen = new Set();
  const stack = [];
  let dataStart = -1;
  for (const match of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:\s*)?|[{}[\]]/g)) {
    if (!match[1]) {
      if (match[0] === '{' || match[0] === '[') stack.push(match.index);
      else stack.pop();
      continue;
    }
    if (!match[2]) continue;
    const key = JSON.parse(match[1]);
    if (key === 'data[paymentLinkId]') throw new Rejection(422);
    const start = match.index + match[0].length;
    if (key === 'data' && allowData && stack.length === 1) dataStart = start;
    // Product lists may repeat fields such as "sum". Only the two supported
    // levels contribute facts to the event fingerprint.
    const envelope = stack.length === 1 || (stack.length === 2 && stack[1] === dataStart);
    const reviewField = review && ['asmachta','paymentDate','paymentLinkProcessId'].includes(key);
    if (key !== 'paymentLinkId' && key !== 'data' &&
        !(pending && envelope && (identityFields.has(key) || reviewField))) continue;
    // Grow's PaymentLinks example has status on the envelope and a separate
    // transaction status under data. Never relax page / transaction uniqueness.
    const slot = key === 'status' && stack.length === 2 ? 'data.status' : key;
    if (seen.has(slot)) throw new Rejection(422);
    seen.add(slot);
    if (key === 'transactionId' && text[start] !== '"' &&
        !/^[1-9][0-9]*\s*[,}]/.test(text.slice(start))) throw new Rejection(422);
    if (key === 'paymentLinkId') {
      // A decimal rounded to the expected integer is still a different ID.
      if (text[start] !== '"' && text.slice(start).match(/^[^,\s}]+/)?.[0] !== pageId) throw new Rejection(422);
    }
  }
  if (seen.has('paymentLinkId') && !Object.hasOwn(value, 'paymentLinkId') &&
      !(allowData && value.data && Object.hasOwn(value.data, 'paymentLinkId'))) throw new Rejection(422);
  return value;
}

async function readBody(req) {
  const mime = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const format = new Map([
    ['application/json','json'],
    ['application/x-www-form-urlencoded','form'],
    ['multipart/form-data','multipart'],
  ]).get(mime);
  if (!format || req.headers['content-encoding']) throw new Rejection(415);
  if (Number(req.headers['content-length']) > limit) throw new Rejection(413);
  // Do not use a parsed req.body. Bound even chunked transfers before parsing.
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    bytes += chunk.length;
    if (bytes > limit) throw new Rejection(413);
    chunks.push(chunk);
  }
  if (!bytes) throw new Rejection(400);
  return { raw: Buffer.concat(chunks), format };
}

async function parseDelivery(req, identity) {
  const { raw, format } = await readBody(req);
  const keys = new Set();
  const statuses = new Map();
  function add(key, value, nested = false) {
    const name = key.replace(/^data\[([a-zA-Z]+)\]$/, '$1');
    if (!allowed.includes(name)) return;
    if (name === 'paymentLinkId') {
      if (keys.has(name) || (value !== pageId && value !== Number(pageId))) throw new Rejection(422);
    }
    if (identity && identityFields.has(name)) {
      const scope = nested || key === 'data[status]' ? 'data' : 'root';
      const alreadySeen = name === 'status' ? statuses.has(scope) : keys.has(name);
      if (alreadySeen || !['string','number'].includes(typeof value) ||
          (typeof value === 'number' && !Number.isSafeInteger(Math.trunc(value))) ||
          String(value).length > 80) throw new Rejection(422);
      if (name === 'status') statuses.set(scope, String(value));
      else identity[name] = String(value);
    }
    if (typeof value === 'object' || typeof value === 'undefined') return;
    keys.add(name);
  }
  function object(data, nested = false) {
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Rejection(400);
    for (const key of allowed) if (Object.hasOwn(data,key)) add(key,data[key],nested);
  }
  try {
    if (format === 'json') {
      const body = parseEnvelope(raw.toString('utf8'), true, !!identity);
      object(body);
      if (body.data != null) object(body.data, true);
    } else {
      const fields = await new Response(raw, {headers:{'content-type': req.headers['content-type']}}).formData();
      if (fields.getAll('data').length > 1) throw new Rejection(422);
      for (const [key,value] of fields) {
        if (typeof value !== 'string') throw new Rejection(415);
        if (key === 'data') object(parseEnvelope(value, false, !!identity), true);
        else add(key,value);
      }
    }
  } catch (error) {
    throw error instanceof Rejection ? error : new Rejection(400);
  }
  // A process identifier cannot stand in for a payment page. The page
  // declaration scopes diagnostics only and is never proof of origin.
  if (!keys.has('paymentLinkId')) throw new Rejection(422);
  if (statuses.size) identity.status = statuses.get('data') ?? statuses.get('root');
  if (statuses.size === 2) identity.envelopeStatus = statuses.get('root');
  const report = {format, fields:allowed.filter(key => keys.has(key))};
  // A matching label only suggests what to check in the provider's documentation.
  // No header values, arbitrary header names or claims of authenticity.
  const signatureHeaders = ['signature', 'signature-input', 'x-signature', 'x-grow-signature',
    'x-meshulam-signature', 'webhook-signature', 'x-webhook-signature'];
  if (signatureHeaders.some(name => Object.hasOwn(req.headers, name))) report.signatureHeaderPresent = true;
  return report;
}

export function inspectDelivery(req) {
  return parseDelivery(req);
}

// For the private writer only. Never return this object over HTTP or cache it.
export async function readPendingDelivery(req) {
  const identity = Object.create(null);
  const report = await parseDelivery(req, identity);
  if (!/^[1-9][0-9]{0,19}$/.test(identity.transactionId ?? '')) throw new Rejection(422);
  return { report, identity };
}

// A claimed page is required even for unverified, hash-only review.
export async function readReviewDelivery(req) {
  const { raw, format } = await readBody(req);
  if (format !== 'json') throw new Rejection(415);
  let root;
  try {
    root = parseEnvelope(raw.toString('utf8'), true, true, true);
  } catch (error) {
    throw error instanceof Rejection ? error : new Rejection(400);
  }
  const data = root.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Rejection(422);
  if (!Object.hasOwn(root,'paymentLinkId') && !Object.hasOwn(data,'paymentLinkId')) throw new Rejection(422);
  for (const level of [root, data]) {
    if (Object.hasOwn(level,'paymentLinkId') && ![pageId,Number(pageId)].includes(level.paymentLinkId)) {
      throw new Rejection(422);
    }
    for (const key of ['currency','currencyCode']) {
      if (Object.hasOwn(level,key) && !['ILS','376',376].includes(level[key])) throw new Rejection(422);
    }
  }
  const decimalId = value => (typeof value === 'string' || Number.isSafeInteger(value))
    && /^[1-9][0-9]{0,19}$/.test(String(value));
  if (!decimalId(data.transactionId) || !decimalId(data.paymentLinkProcessId)) throw new Rejection(422);
  if (!['string','number'].includes(typeof data.sum) || Object.hasOwn(data,'paymentSum')) throw new Rejection(422);
  const parts = /^([0-9]{1,10})(?:\.([0-9]{1,2}))?$/.exec(String(data.sum));
  if (!parts) throw new Rejection(422);
  const minor = Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
  const date = typeof data.paymentDate === 'string' &&
    /^(\d{1,2})\/(\d{1,2})\/(?:20)?(\d{2})$/.exec(data.paymentDate);
  if (!date) throw new Rejection(422);
  const day = '20' + date[3] + '-' + date[2].padStart(2,'0') + '-' + date[1].padStart(2,'0');
  const parsed = Date.parse(day);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0,10) !== day) throw new Rejection(422);
  // The ledger has a separate transaction reference. Compare asmachta
  // only to the card approval code, keeping all leading zeroes.
  const reference = data.asmachta;
  if (reference != null && reference !== '' &&
      (!(typeof reference === 'string' || Number.isSafeInteger(reference)) ||
       !/^[A-Za-z0-9-]{1,40}$/.test(String(reference)))) throw new Rejection(422);
  const facts = [root.status, data.status, data.statusCode, data.transactionTypeId,
    data.eventType, data.originalTransactionId].map(value => {
      if (value == null) return null;
      if (!['string','number'].includes(typeof value) || String(value).length > 80) throw new Rejection(422);
      return String(value);
    });
  return { transaction: String(data.transactionId), reference: String(reference ?? ''), day, minor, facts };
}
