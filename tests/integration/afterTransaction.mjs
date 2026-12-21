// Runs exclusively against the local disposable clone made by grow-postgres.sh.
import { readFile } from 'node:fs/promises';
import { createHash,randomBytes } from 'node:crypto';
import { createServer,request } from 'node:http';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { afterTransaction } from '../../server/grow/afterTransaction.js';

const {QA_PORT:port,QA_WRITER_PASSWORD:password,POSTGRES_PASSWORD:root}=process.env;
assert.ok(/^\d+$/.test(port) && password && root);
const address='127.0.0.1:'+port+'/kh_account_hook_test';
const options={ssl:'verify-full',max:6};
const db=postgres('postgres://postgres:'+root+'@'+address,options);
const limited=postgres('postgres://anon:'+password+'@'+address,options);
const [keys]=await db`select jsonb_object_agg(name,decrypted_secret) as dict from vault.decrypted_secrets`;
const webhookKey=randomBytes(32).toString('hex');
const cfg={VERCEL_ENV:'production',GROW_AFTER_TRANSACTION:'approved-ils-v1',
  GROW_HOOK_START_DAY:'2020-02-02',GROW_HOOK_KEY_SHA256:createHash('sha256').update(webhookKey).digest('hex'),
  GROW_WRITER_KEY:keys.dict.kh_grow_writer_v1,GROW_MATCH_KEY:keys.dict.kh_grow_match_v1,
  VITE_SUPABASE_URL:'https://exampleexampleexampl.supabase.co',VITE_SUPABASE_ANON_KEY:'local'};
let writes=0,leak=false;
globalThis.fetch=async (url,opts)=>{
  assert.equal(url.pathname,'/rest/v1/rpc/kh_grow_settle_v1');
  const {message,mac}=JSON.parse(opts.body);
  if ([webhookKey,'PRIVATE_FIXTURE','fixture-charge'].some(s=>opts.body.includes(s))) leak=true;
  writes++;
  const [out]=await limited`select public.kh_grow_settle_v1(${message},${mac}) as outcome`;
  return Response.json(out.outcome);
};
const server=createServer(afterTransaction(cfg));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const send=(change={})=>new Promise((resolve,reject)=>{
  const req=request({hostname:'127.0.0.1',port:server.address().port,method:'POST',
    path:'/api/grow/after-transaction',headers:{host:'www.kfarhirur.com','content-type':'application/json'}},res=>{
    let bytes=0;
    res.on('data',chunk=>bytes+=chunk.length);
    res.on('end',()=>resolve(bytes ? -1 : res.statusCode));
  });
  req.on('error',reject);
  req.end(JSON.stringify({webhookKey,identifyParam:'PRIVATE_FIXTURE',transactionCode:'fixture-charge',
    paymentSum:'14.99',paymentDate:'02/02/20',paymentDesc:'גיוס המונים',paymentSource:'Payment Links',
    paymentType:'רגיל',fullName:'PRIVATE_FIXTURE',...change}));
});
const total=async()=>(await limited`select public.kh_grow_total_v1(${checkout}) as n`)[0].n;
try {
  const setup=await readFile(new URL('../../scripts/grow-hook-scope.sql',import.meta.url),'utf8');
  await db.unsafe(setup,[cfg.GROW_HOOK_START_DAY,checkout]);
  assert.equal(await send(),503);
  await db`update kh_grow_private.campaign set enabled=true`;
  writes=0;
  for(const change of [{paymentDate:'01/02/20',paymentSum:'1.00'}, {paymentType:'זיכוי'},
      {paymentSum:'-14.99'}, {paymentDesc:'unrelated'}, {paymentSource:'other'},
      {webhookKey:'wrong'},{isRefund:true},{status:'pending'}]){
    assert.equal(await send(change),200);
  }
  assert.equal(writes,0);
  const results=await Promise.all(Array.from({length:12},()=>send()));
  assert.ok(results.every(status=>status===200));
  assert.equal(writes,12);
  assert.equal(await total(),null);
  await db`update kh_grow_private.campaign set published=true`;
  assert.equal(Number(await total()),1499);
  assert.equal(await send({paymentSum:'104.00'}),200);
  assert.equal(Number(await total()),1499);
  assert.equal(await send({paymentDate:'01/02/20',transactionCode:'trial',paymentSum:'1.00'}),200);
  assert.equal(await send({transactionCode:'fixture-charge-2',paymentSum:'1.00'}),200);
  assert.equal(Number(await total()),1599);
  assert.equal(leak,false);
  const rows=await db`select * from kh_grow_private.settled`;
  assert.equal(rows.length,2);
  assert.deepEqual(Object.keys(rows[0]).sort(),['net_agorot','payment_day','transaction_tag']);
  await db`update kh_grow_private.campaign set enabled=false,published=false`;
  assert.equal(await total(),null);
  assert.equal(await send(),503);
  console.log('PASS account hook HTTP -> signed RPC -> PostgreSQL: idempotency, scope, cutoff, integer total, privacy and stop switch');
} finally {
  server.close();
  await Promise.all([limited.end(),db.end()]);
}
