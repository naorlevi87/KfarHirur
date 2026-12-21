import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { configuredInbox, createReceiver } from '../server/grow/inbox.js';

const secret = randomBytes(32);
const sample = { paymentLinkId: '3228720', transactionId: '4281776139', sum: '1.00', statusCode: '0' };
const endpoint = '/api/grow/fundraising';
function entry(write) {
  const receive = createReceiver(() => assert.fail('unexpected fallback'), { secret, write });
  return async (body, { host = 'www.kfarhirur.com', url = endpoint, mime = 'application/json' } = {}) => {
    const content = typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from([Buffer.from(content)]);
    Object.assign(req, { method: 'POST', headers: { host, 'content-type': mime }, url });
    const res = { setHeader() {}, end(text) { this.body = JSON.parse(text); } };
    await receive(req, res);
    assert.deepEqual(res.body, { received: res.statusCode === 200, verified: false, counted: false });
    return res.statusCode;
  };
}

test('preview and missing/unsafe config cannot enable durable ingestion', () => {
  const env = { VERCEL_ENV: 'production', GROW_PENDING_INGEST: 'pending-v1', GROW_MATCH_KEY: secret.toString('hex') };
  assert.equal(configuredInbox({ ...env, VERCEL_ENV:'preview' }), null);
  assert.equal(configuredInbox({ VERCEL_ENV:'production' }), null);
  assert.equal(configuredInbox({...env,GROW_PENDING_INGEST:'unassigned-v1'}),null);
  const full = { ...env, GROW_WRITER_KEY: randomBytes(32).toString('hex'), VITE_SUPABASE_ANON_KEY: 'local',
    VITE_SUPABASE_URL: 'https://exampleexampleexampl.supabase.co' };
  assert.equal(typeof configuredInbox(full).write, 'function');
  for (const url of [undefined, 'http://localhost', 'https://other.invalid', full.VITE_SUPABASE_URL + '/redirect']) {
    assert.equal(configuredInbox({ ...full, VITE_SUPABASE_URL:url }).write, undefined);
  }
  assert.equal(configuredInbox({ ...full, GROW_WRITER_KEY:undefined }).write, undefined);
  assert.equal(configuredInbox({ ...full, GROW_DIAGNOSTIC_WINDOW:'{}' }).write, undefined);
});

test('binding, ambiguity and limits are enforced before any write', async () => {
  let writes = 0;
  const send = entry(async () => { writes++; return 'stored'; });
  assert.equal(await send(sample, { host:'other.invalid' }),404);
  assert.equal(await send(sample, { url:endpoint + '?page=3228720' }),404);
  assert.equal(await send('x'.repeat(16385)),413);
  for (const data of [
    { ...sample, paymentLinkId: '1' }, { ...sample, paymentLinkId: undefined },
    { ...sample, data:{ transactionId: sample.transactionId } }, { ...sample, transactionId: 'not-an-id' },
    { ...sample, transactionId: undefined, transactionCode: sample.transactionId },
    '{"paymentLinkId":3228720,"transactionId":1,"transactionId":2}',
    '{"paymentLinkId":3228720,"transactionId":12.00000000000000001}',
    '{"paymentLinkId":3228720,"transactionId":9007199254740999}',
  ]) assert.equal(await send(data),422);
  assert.equal(writes,0);
});

test('request values and unrelated product data cannot enter the pending row', async () => {
  const rows = [];
  const send = entry(async row => { rows.push(row); return 'stored'; });
  assert.equal(await send({data:{...sample,payerName:'PRIVATE', signature:'PRIVATE', productData:[{sum:3},{sum:6}]}}),200);
  assert.equal(await send({ ...sample, sum:1, payerName:'CHANGED' }),200);
  assert.equal(await send({ ...sample, sum:2 }),200);
  assert.equal(await send({ ...sample, eventType:'refund' }),200);
  assert.equal(rows[0].event,rows[1].event);
  assert.notEqual(rows[0].event,rows[2].event);
  assert.notEqual(rows[0].event,rows[3].event);
  assert.equal(new Set(rows.map(r => r.transaction)).size,1);
  assert.deepEqual(Object.keys(rows[0]).sort(),['event','fields','page','signatureHint','transaction']);
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|CHANGED|payerName|productData|4281776139/);
});

test('no acknowledgement before persistence, during errors or on unknown result', async () => {
  let release;
  const commit = new Promise(resolve => { release = resolve; });
  let replied = false;
  const waiting = entry(() => commit)(sample).then(status => { replied = true; return status; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(replied,false);
  release('stored');
  assert.equal(await waiting,200);
  for (const result of ['full',undefined,{},'unknown']) assert.equal(await entry(async()=>result)(sample),503);
  assert.equal(await entry(async()=>{throw Error('PRIVATE');})(sample),503);
  assert.equal(await entry(async()=>'duplicate')(sample),200);
});

test('documented PaymentLinks envelope separates root and transaction status, never guesses the page', async () => {
  const rows = [];
  const send = entry(async row => { rows.push(row); return 'stored'; });
  // Sanitized shape from developers.grow.business/docs/webhooks, new system.
  const data = { transactionId:'1234567', paymentLinkProcessId:'3228720',
    sum:'1', status:'שולם', statusCode:'2', transactionTypeId:'1', paymentType:'2' };
  const envelope = { err:'', status:'1', data };
  assert.equal(await send(envelope),422);
  assert.equal(await send({...envelope,data:{ ...data, paymentLinkId:'1' }}),422);
  const scoped = {...data,paymentLinkId:'3228720'};
  const repeated = JSON.stringify({ ...envelope, data:scoped }).replace('"שולם"', '"שולם","status":"x"');
  assert.equal(await send(repeated),422);
  assert.equal(await send('status=1&status=2&paymentLinkId=3228720&transactionId=1',
    {mime:'application/x-www-form-urlencoded'}),422);
  assert.equal(rows.length,0);
  assert.equal(await send({...envelope,data:scoped}),200);
  assert.equal(await send(new URLSearchParams({ data:JSON.stringify(scoped), status:'1' }).toString(),
    {mime:'application/x-www-form-urlencoded'}),200);
  assert.equal(rows[0].event,rows[1].event);
  assert.equal(await send({status:'0',data:scoped}),200);
  assert.equal(await send({status:'1',data:{...scoped,status:'x'}}),200);
  assert.equal(new Set(rows.map(r=>r.event)).size,3);
  assert.doesNotMatch(JSON.stringify(rows),/שולם|1234567/);
});

test('review needs the exact page, never infers it from a process and retains no payload data', async () => {
  const rows = [];
  const receive = createReceiver(null,{secret,review:true,write:async row => { rows.push(row); return 'stored'; }});
  const data = { paymentLinkId:'3228720', transactionId:'100001', paymentLinkProcessId:'3228720', paymentDate:'21/12/26', sum:'1',
    asmachta:'012345', status:'שולם', payerPhone:'PRIVATE', transactionToken:'SECRET' };
  async function send(payload) {
    const req = Readable.from([Buffer.from(payload)]);
    Object.assign(req,{method:'POST',url:endpoint,headers:{host:'www.kfarhirur.com','content-type':'application/json'}});
    const res = {setHeader(){},end(text){this.data=JSON.parse(text);}};
    await receive(req,res);
    assert.deepEqual(res.data,{received:res.statusCode===200,verified:false,counted:false});
    return res.statusCode;
  }
  const body = extra => JSON.stringify({status:'1',data:{...data,...extra}});
  for (const extra of [
    {paymentLinkId:undefined}, {paymentLinkId:'1'}, {paymentLinkId:null}, {transactionId:undefined}, {paymentLinkProcessId:undefined},
    {paymentDate:'31/2/26'}, {sum:'1.001'}, {currency:'USD'}, {asmachta:['012345']},
  ]) assert.equal(await send(body(extra)),422);
  assert.equal(await send(body().replace('"012345"', '"012345","asmachta":"777"')),422);
  assert.equal(rows.length,0);
  assert.equal(await send(body()),200);
  assert.equal(await send(body({sum:'1.00',paymentDate:'21/12/2026',paymentLinkProcessId:'99'})),200);
  assert.deepEqual(rows[0], rows[1]);
  assert.deepEqual(Object.keys(rows[0]).sort(),['event','ref','tx']);
  for (const value of Object.values(rows[0])) assert.match(value,/^[0-9a-f]{64}$/);
  assert.equal(await send(body({asmachta:undefined})),200);
  assert.equal(rows[2].ref,null);
});
