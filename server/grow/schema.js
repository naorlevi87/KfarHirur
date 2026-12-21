import { Buffer } from "node:buffer";
// Output is a subset of these constants only. Never emit unknown keys or values.
const allowed = [
  'transactionId', 'transactionCode', 'paymentLinkId', 'paymentLinkProcessId',
  'status', 'statusCode', 'paymentStatus', 'sum', 'paymentSum', 'currency',
  'currencyCode', 'transactionType', 'transactionTypeId', 'paymentType',
  'paymentDate', 'processId', 'eventType', 'originalTransactionId',
];
const limit = 16384;
class Rejection extends Error {
  constructor(code) { super('rejected'); this.code = code; }
}
export function responseCode(e) {
  return e instanceof Rejection ? e.code : 503;
}
export async function inspectDelivery(req) {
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
  const raw = Buffer.concat(chunks);
  const keys = new Set();
  function add(key, value) {
    const name = key.replace(/^data\[([a-zA-Z]+)\]$/, '$1');
    if (!allowed.includes(name)) return;
    if (name === 'paymentLinkId' && !['3228720',3228720].includes(value)) throw new Rejection(422);
    if (typeof value === 'object' || typeof value === 'undefined') return;
    keys.add(name);
  }
  function object(data) {
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Rejection(400);
    for (const key of allowed) if (Object.hasOwn(data,key)) add(key,data[key]);
  }
  try {
    if (format === 'json') {
      const body = JSON.parse(raw.toString('utf8'));
      object(body);
      if (body.data != null) object(body.data);
    } else {
      const fields = await new Response(raw, {headers:{'content-type': req.headers['content-type']}}).formData();
      for (const [key,value] of fields) {
        if (typeof value !== 'string') throw new Rejection(415);
        if (key === 'data') object(JSON.parse(value));
        else add(key,value);
      }
    }
  } catch (error) {
    throw error instanceof Rejection ? error : new Rejection(400);
  }
  if (!keys.size) throw new Rejection(422);
  return {format, fields:allowed.filter(key => keys.has(key))};
}
