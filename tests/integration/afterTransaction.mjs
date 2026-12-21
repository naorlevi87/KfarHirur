// Runs exclusively against the local disposable clone made by grow-postgres.sh.
import { readFile } from 'node:fs/promises';
import { createHash,randomBytes,randomUUID } from 'node:crypto';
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
const webhookKey=randomUUID();
const identifyParam=randomBytes(32).toString('hex');
const trial='00fixture-Trial';
const digest=value=>createHash('sha256').update(value).digest('hex');
const cfg={VERCEL_ENV:'production',GROW_AFTER_TRANSACTION:'approved-ils-v2',GROW_HOOK_PARAM_PRIVATE:'confirmed',
  GROW_HOOK_UUID_SHA256:digest(webhookKey),GROW_HOOK_IDENTIFY_SHA256:digest(identifyParam),
  GROW_WRITER_KEY:keys.dict.kh_grow_writer_v1,GROW_MATCH_KEY:keys.dict.kh_grow_match_v1,
  VITE_SUPABASE_URL:'https://exampleexampleexampl.supabase.co',VITE_SUPABASE_ANON_KEY:'local'};
let writes=0,leak=false;
globalThis.fetch=async (url,opts)=>{

  const {message,mac}=JSON.parse(opts.body);
  if ([webhookKey,identifyParam,trial,digest(trial),'PRIVATE_FIXTURE','fixture-charge'].some(s=>opts.body.includes(s))) leak=true;
  if (url.pathname==='/rest/v1/rpc/kh_grow_hook_check_v1') {
    const [row]=await limited`select public.kh_grow_hook_check_v1(${message},${mac}) as outcome`;
    return Response.json(row.outcome);
  }
  assert.equal(url.pathname,'/rest/v1/rpc/kh_grow_settle_v1');
  writes++;
  const [out]=await limited`select public.kh_grow_settle_v1(${message},${mac}) as outcome`;
  return Response.json(out.outcome);
};
const probe=afterTransaction(Object.fromEntries(Object.entries(cfg).filter(([k])=>
  !k.startsWith('GROW_HOOK_') && k!=='GROW_AFTER_TRANSACTION')));
let handler=probe;
const server=createServer((req,res)=>handler(req,res));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const send=(change={})=>new Promise((resolve,reject)=>{
  const req=request({hostname:'127.0.0.1',port:server.address().port,method:'POST',
    path:'/api/grow/after-transaction',headers:{host:'www.kfarhirur.com','content-type':'application/json'}},res=>{
    let bytes=0;
    res.on('data',chunk=>bytes+=chunk.length);
    res.on('end',()=>resolve(bytes ? -1 : res.statusCode));
  });
  req.on('error',reject);
  req.end(JSON.stringify({webhookKey,identifyParam,transactionCode:'fixture-charge',
    paymentSum:'14.99',paymentDate:'02/02/20',paymentDesc:'גיוס המונים',paymentSource:'Payment Links',
    paymentType:'רגיל',fullName:'PRIVATE_FIXTURE',...change}));
});
const total=async()=>(await limited`select public.kh_grow_total_v1(${checkout}) as n`)[0].n;
try {
  const [year,month,day]=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(Date.now()).split('-');
  const sample={paymentSum:'1.00',paymentDate:[day,month,year.slice(2)].join('/')};
  assert.equal(await send(sample),404);
  await db`insert into kh_grow_private.hook_check(expires_at) values(now()+interval '30 minutes')`;
  assert.equal((await limited`select public.kh_grow_hook_check_v1('{}',repeat('0',64)) as status`)[0].status,'denied');
  for (const diff of [{paymentSum:'2'},{paymentDate:'01/01/20'},{paymentDesc:'other'},{currency:'USD'}])
    assert.equal(await send({...sample,...diff}),200);
  const [diagnostic]=await db`select wire_profile from kh_grow_private.hook_check`;
  assert.equal(diagnostic.wire_profile.length,16);
  assert.equal(diagnostic.wire_profile[4],'0');
  const seen=async()=>(await db`select seen_at is not null as received, param_present as present,
    param_hash is not null as strong, shape_ok as shape, extra_fields as extra from kh_grow_private.hook_check`)[0];
  assert.equal((await seen()).received,false);
  assert.equal(await send({...sample,identifyParam:'',newField:'PRIVATE_FIXTURE'}),200);
  assert.deepEqual({...await seen()},{received:true,present:false,strong:false,shape:false,extra:true});
  assert.equal(await send(sample),404);
  await db`delete from kh_grow_private.hook_check`;
  await db`insert into kh_grow_private.hook_check(expires_at) values(now()+interval '30 minutes')`;
  assert.equal(await send({data:{paymentSum:'1'},fullName:'PRIVATE_FIXTURE'}),200);
  assert.equal((await seen()).received,false);
  assert.equal(await send({...sample,paymentDate:day+'/'+month+'/'+year,transactionCode:12345}),200);
  assert.equal((await seen()).received,true);
  assert.equal((await seen()).shape,false);
  await db`delete from kh_grow_private.hook_check`;
  await db`insert into kh_grow_private.hook_check(expires_at) values(now()+interval '30 minutes')`;
  await Promise.all(Array.from({length:8},()=>send(sample)));
  assert.deepEqual({...await seen()},{received:true,present:true,strong:true,shape:true,extra:false});
  assert.equal((await db`select * from kh_grow_private.settled`).length,0);
  assert.equal(writes,0);
  assert.equal(leak,false);
  console.log('PASS one-shot check, quarantine and closure');
  await db`update kh_grow_private.writer_control set account_inbox=true`;
  assert.equal(await send({paymentDesc:'other'}),200);
  assert.equal(await send({...sample,asmachta:'0123456789'}),200);
  assert.equal(await send({...sample,asmachta:'0123456789'}),200);
  assert.equal(await send({transactionCode:'fixture-next',paymentSum:17.5}),200);
  const inbox=await db`select minor,ref is not null as matched from kh_grow_private.account_deliveries order by minor`;
  assert.deepEqual(inbox.map(r=>[Number(r.minor),r.matched]),[[100,true],[1750,false]]);
  assert.equal((await db`select * from kh_grow_private.settled`).length,0);
  await db`update kh_grow_private.writer_control set account_inbox=false`;
  console.log('PASS permanent receipt, duplicate and separate publication');
  handler=afterTransaction(cfg);
  const setup=await readFile(new URL('../../scripts/grow-hook-scope.sql',import.meta.url),'utf8');
  for (const invalid of ['',digest(''),null,'malformed']) {
    assert.equal((await db.unsafe(setup,[invalid,checkout])).count,0);
  }
  assert.equal((await db.unsafe(setup,[digest(trial),checkout])).count,1);
  assert.equal((await db.unsafe(setup,[digest('other'),checkout])).count,0);
  assert.equal(await send(),503);
  await db`update kh_grow_private.campaign set enabled=true`;
  writes=0;
  for(const change of [{identifyParam:'wrong'}, {webhookKey:randomUUID()}, {paymentType:'זיכוי'},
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
  for (const change of [{},{paymentDate:'03/02/20',paymentSum:'91.00'}]) {
    assert.equal(await send({transactionCode:trial,paymentSum:'1.00',...change}),200);
    assert.equal(Number(await total()),1499);
  }
  // A real shekel on the same day must survive even if its ID differs only
  // in case or leading zeros. Earlier genuine dates cannot be filtered out.
  for(const code of [trial.slice(2),trial.toLowerCase()]) {
    assert.equal(await send({transactionCode:code,paymentSum:'1.00'}),200);
  }
  assert.equal(await send({transactionCode:'earlier',paymentSum:'1.00',paymentDate:'01/02/20'}),200);
  assert.equal(Number(await total()),1799);
  assert.equal(leak,false);
  const rows=await db`select * from kh_grow_private.settled`;
  assert.equal(rows.length,4);
  assert.deepEqual(Object.keys(rows[0]).sort(),['net_agorot','payment_day','transaction_tag']);
  await db`update kh_grow_private.campaign set enabled=false,published=false`;
  assert.equal(await total(),null);
  assert.equal(await send(),503);
  console.log('PASS account hook HTTP -> signed RPC -> PostgreSQL: idempotency, UUID + private parameter, exact trial exclusion, same-day and earlier donations, integer total, privacy and stop switch');
} finally {
  server.close();
  await Promise.all([limited.end(),db.end()]);
}
