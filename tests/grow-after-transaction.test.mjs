import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomBytes,createHash } from 'node:crypto';
import { afterTransaction } from '../server/grow/afterTransaction.js';

const secret = randomBytes(32).toString('hex');
const digest = key=>createHash('sha256').update(key).digest('hex');
const env = {VERCEL_ENV:'production',GROW_AFTER_TRANSACTION:'approved-ils-v1',
  GROW_HOOK_KEY_SHA256:digest(secret),GROW_HOOK_START_DAY:'2020-01-02',
  GROW_MATCH_KEY:randomBytes(32).toString('hex'),GROW_WRITER_KEY:randomBytes(32).toString('hex'),
  VITE_SUPABASE_ANON_KEY:'fixture',VITE_SUPABASE_URL:'https://exampleexampleexampl.supabase.co'};
const sample={webhookKey:secret,identifyParam:'IGNORE_ME',transactionCode:'tx-0001',
  paymentDesc:'גיוס המונים',paymentSource:'Payment Links',paymentType:'רגיל',
  paymentSum:'12.30',paymentDate:'02/01/20'};
const path='/api/grow/after-transaction';
async function call(changes={},opts={}) {
  const text=opts.text??JSON.stringify({...sample,...changes});
  const stream=Readable.from([Buffer.from(text)]);
  const headers={host:'www.kfarhirur.com','content-type':'application/json; charset=utf-8',...opts.headers};
  Object.assign(stream,{headers,method:opts.method??'POST',url:opts.url??path});
  const res={setHeader(){},end(value){assert.equal(value,undefined)}};
  await afterTransaction({...env,...opts.env})(stream,res);
  return {status:res.statusCode,unread:!stream.readableEnded};
}

test('disabled by default, requires approved event contract and isolated production setup',async()=>{
  for(const e of [{VERCEL_ENV:'preview'},{GROW_AFTER_TRANSACTION:''},{GROW_HOOK_START_DAY:'2025-02-29'},
      {GROW_HOOK_KEY_SHA256:''},{GROW_HOOK_KEY_SHA256:digest(env.GROW_WRITER_KEY)},
      {GROW_HOOK_KEY_SHA256:digest(env.GROW_MATCH_KEY)},{GROW_MATCH_KEY:''},
      {GROW_REPORT_PUBLIC_KEY:'active'},{GROW_VERIFIED_SCOPE:'active'},{GROW_PENDING_INGEST:'pending-v1'},
      {GROW_DIAGNOSTIC_WINDOW:'active'}]) {
    assert.deepEqual(await call({},{env:e}),{status:404,unread:true});
  }
  for(const opts of [{url:path+'?ignored=1'},{url:path+'/'},{headers:{host:'other.invalid'}}]){
    assert.deepEqual(await call({},opts),{status:404,unread:true});
  }
  assert.deepEqual(await call({},{method:'GET'}),{status:405,unread:true});
});

test('silently discard wrong keys, unrelated events, refund hints, invalid dates and amounts without DB access',async t=>{
  const db=t.mock.method(globalThis,'fetch',async()=>Response.json('stored'));
  for (const change of [
    {webhookKey:undefined},{webhookKey:randomBytes(32).toString('hex')},{webhookKey:1},
    {identifyParam:undefined},{paymentDesc:'גיוס המונים '},{paymentSource:'api'},{paymentType:'זיכוי'},
    {status:'failed'},{eventType:'refund'},{transactionType:'unknown'},{operation:'cancel'},
    {originalTransactionId:'tx'},{currency:'USD'},{currencyCode:'840'},{test:true},
    {paymentDate:'01/01/20'},{paymentDate:'31/02/20'},{paymentDate:'02/01/2020'},{paymentDate:'01/01/99'},
    {transactionCode:''},{transactionCode:13},{transactionCode:'bad id'},
    ...[null,5.55,'-0.10','0','0.00','1.234','1e3','+1','1,020',' 1','10000000000'].map(paymentSum=>({paymentSum})),
  ]) assert.equal((await call(change)).status,200);
  for (const weak of ['ABC1234','1'.repeat(64),'a'.repeat(42)]) {
    assert.equal((await call({webhookKey:weak},{env:{GROW_HOOK_KEY_SHA256:digest(weak)}})).status,200);
  }
  for(const text of ['invalid','[]','x'.repeat(17000),
      '{"paymentSum":"1",'+JSON.stringify(sample).slice(1),
      '{"webhook\\u004bey":"invalid",'+JSON.stringify(sample).slice(1)]) {
    assert.equal((await call({},{text})).status,200);
  }
  for(const headers of [{'content-type':'text/plain'},{'content-encoding':'gzip'},{'content-length':'20000'}]){
    assert.equal((await call({},{headers})).status,200);
  }
  assert.equal(db.mock.callCount(),0);
});

test('exact decimal amounts, stable pseudonyms across rotation and no private fields forwarded',async t=>{
  const seen=[];
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/kh_grow_settle_v1');
    const data=JSON.parse(JSON.parse(opts.body).message);
    seen.push(data);
    return Response.json('stored');
  });
  const next=randomBytes(32).toString('base64url');
  for (const [paymentSum,minor] of [['0.01',1],['1',100],['1.0',100],['12.30',1230],['9999999999.99',999999999999]]) {
    assert.equal((await call({paymentSum,fullName:'IGNORE_ME',payerPhone:'IGNORE_ME',
      identifyParam:'quoted: "paymentSum":2',transactionType:'אשראי'})).status,200);
    assert.equal(seen.at(-1).minor,minor);
  }
  await call({webhookKey:next,identifyParam:null},{env:{GROW_HOOK_KEY_SHA256:digest(next)}});
  assert.equal(seen.length,6);
  assert.equal(new Set(seen.map(x=>x.tx)).size,1);
  for(const fact of seen) {
    assert.deepEqual(Object.keys(fact).sort(),['aud','binding','day','iat','minor','state','tx']);
    assert.equal(fact.day,'2020-01-02');
    assert.equal(fact.state,'paid');
    assert.equal([secret,next,'IGNORE_ME','tx-0001','quoted'].some(v=>JSON.stringify(fact).includes(v)),false);
  }
});

test('duplicates and conflicts never add to the ledger, temporary failures are retryable',async t=>{
  const db=t.mock.method(globalThis,'fetch',async()=>Response.json('duplicate'));
  assert.equal((await call()).status,200);
  db.mock.mockImplementation(async()=>Response.json('conflict'));
  assert.equal((await call()).status,200);
  db.mock.mockImplementation(async()=>Response.json('disabled'));
  assert.equal((await call()).status,503);
  db.mock.mockImplementation(async()=>{throw Error('never expose this')});
  assert.equal((await call()).status,503);
});
