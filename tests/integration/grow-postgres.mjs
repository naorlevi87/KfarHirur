import { checkSettlement } from './settled.mjs';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { createHmac } from 'node:crypto';
import postgres from 'postgres';
import { checkPageReview, checkWriter, transactionTag } from '../../server/grow/inbox.js';

const { QA_PORT: port, QA_WRITER_PASSWORD: password, POSTGRES_PASSWORD } = process.env;
assert.ok(/^\d+$/.test(port) && password && POSTGRES_PASSWORD);
const local = '127.0.0.1:' + port + '/postgres';
const writer = 'postgres://anon:' + password + '@' + local;
const options = { ssl: 'verify-full', max: 1 };
const sql = postgres('postgres://postgres:' + POSTGRES_PASSWORD + '@' + local, options);
const limited = postgres(writer, { ...options, max: 5 });
const [keys] = await sql`select jsonb_object_agg(name,decrypted_secret) as dict from vault.decrypted_secrets`;
const key = Buffer.from(keys.dict.kh_grow_match_v1, 'hex');
async function rpc(message, mac) {
  const [row] = await limited`select public.kh_grow_receive_v1(${message},${mac}) as outcome`;
  return row.outcome;
}
// Simulate only the PostgREST transport. All checks and writes use Postgres.
globalThis.fetch = async (url, opts) => {

  const {message,mac} = JSON.parse(opts.body);
  assert.doesNotMatch(message,/NO_PRIVATE_TEXT|481263990012|payerName|transactionToken/);
  if (url.pathname === '/rest/v1/rpc/kh_grow_review_v1') {
    const parsed = JSON.parse(message);
    assert.deepEqual(Object.keys(parsed).sort(),['aud','event','iat','mode','page','ref','tx']);
    assert.equal(parsed.page,3228720);
    assert.equal(parsed.aud,'kh-grow-page-review-v2');
    for (const label of ['tx','event','ref']) assert.match(parsed[label],/^[a-f0-9]{64}$/);
    const [row] = await limited`select public.kh_grow_review_v1(${message},${mac}) as outcome`;
    return Response.json(row.outcome);
  }
  assert.equal(url.pathname, '/rest/v1/rpc/kh_grow_receive_v1');
  return Response.json(await rpc(message,mac));
};
Object.assign(process.env, {
  VERCEL_ENV: 'production', GROW_MATCH_KEY: key.toString('hex'),
  GROW_PENDING_INGEST: 'pending-v1', GROW_WRITER_KEY: keys.dict.kh_grow_writer_v1,
  VITE_SUPABASE_ANON_KEY:'local', VITE_SUPABASE_URL:'https://exampleexampleexampl.supabase.co',
  GROW_DIAGNOSTIC_WINDOW: '',
});
const { default: handler } = await import('../../api/grow/fundraising.js');
let route = handler;
const server = createServer((req,res)=>route(req,res));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const sample = { paymentLinkId:'3228720', transactionId:'481263990012', statusCode:'0',
  sum:'1.00', payerName:'NO_PRIVATE_TEXT', transactionToken:'NO_PRIVATE_TEXT' };

async function send(data, expected, form = false) {
  const body = form ? new URLSearchParams(data).toString() : JSON.stringify(data);
  const result = await new Promise((resolve, reject) => {
    const req = request({ hostname:'127.0.0.1', port:server.address().port,
      method:'POST', path:'/api/grow/fundraising',
      headers:{host:'www.kfarhirur.com','content-type':form ? 'application/x-www-form-urlencoded' : 'application/json'},
    }, async res => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({status:res.statusCode, payload:JSON.parse(text)});
    });
    req.on('error',reject);
    req.end(body);
  });
  assert.equal(result.status, expected);
  assert.deepEqual(result.payload, {received:expected === 200, verified:false, counted:false});
}
const reviewSQL = await readFile(new URL('../../scripts/grow-review.sql',import.meta.url),'utf8');
async function review(id=sample.transactionId, page=sample.paymentLinkId, minor=100, currency='ILS', paid=true) {
  const [reply] = await sql.unsafe(reviewSQL,[id,page,minor,currency,paid]);
  return reply.result;
}
async function count(n) {
  const [r] = await sql`select count(*)::int as n from kh_grow_private.pending`;
  assert.equal(r.n,n);
}
try {
  assert.equal((await sql`show ssl`)[0].ssl, 'on');
  for (const role of ['anon','authenticated','service_role']) {
    const [r] = await sql`select has_schema_privilege(${role},'kh_grow_private','USAGE') as allowed`;
    assert.equal(r.allowed,false);
  }
  await assert.rejects(limited`select * from kh_grow_private.pending`, {code:'42501'});
  await assert.rejects(limited`delete from kh_grow_private.pending`, {code:'42501'});
  await assert.rejects(limited`select kh_grow_private.enqueue(123,repeat('a',64),repeat('b',64),array['transactionId','paymentLinkId'],false)`, {code:'42501'});
  assert.equal(await rpc('{}','0'.repeat(64)), 'denied');
  const expired = JSON.stringify({mode:'check',aud:'kh-grow-v1',page:3228720,iat:1});
  assert.equal(await rpc(expired,createHmac('sha256',process.env.GROW_WRITER_KEY).update(expired).digest('hex')), 'denied');
  await send(sample,503);
  assert.equal(await checkWriter({...process.env,GROW_PENDING_INGEST:''}),true);
  await count(0);
  assert.ok((await sql`select last_synthetic_check from kh_grow_private.writer_control`)[0].last_synthetic_check);
  const closed = {...process.env,GROW_PENDING_INGEST:''};
  assert.equal(await checkPageReview(process.env),false);
  assert.equal(await checkPageReview({...closed,GROW_MATCH_KEY:'a'.repeat(64)}),false);
  assert.equal(await checkPageReview(closed),true);
  assert.equal((await sql`select count(*)::int n from kh_grow_private.unassigned`)[0].n,0);
  assert.ok((await sql`select last_page_review_check from kh_grow_private.writer_control`)[0].last_page_review_check);
  await sql`update kh_grow_private.writer_control set allow_pending=true`;
  assert.equal(await checkPageReview(closed),false);
  console.log('PASS missing/expired signature, database gate, isolated rollback and separate receipt');
  await send({...sample,paymentLinkId:undefined},422);
  await send({...sample,paymentLinkId:'999'},422);
  await send({...sample,transactionId:undefined},422);
  await count(0);
  const example = {err:'',status:'1',data:{transactionId:'1234567',paymentLinkProcessId:'3228720',status:'שולם',statusCode:'2',sum:'1'}};
  await send(example,422);
  await count(0);
  assert.equal(await review(),'no_delivery');
  console.log('PASS permissions, wrong page, missing identifiers, zero records');
  await Promise.all(Array.from({length:12},(_,i)=>send(i%2?{data:sample}:sample,200,i%2===0)));
  await count(1);
  const [row] = await sql`select * from kh_grow_private.pending`;
  assert.equal(row.transaction_tag,transactionTag(key,sample.transactionId));
  assert.doesNotMatch(JSON.stringify(row), /NO_PRIVATE_TEXT|481263990012|payerName|transactionToken/);
  assert.equal(await review(),'candidate');
  assert.equal(await review('999'),'no_delivery');
  assert.equal(await review(undefined,'2'),'insufficient_evidence');
  assert.equal(await review(undefined,undefined,200),'insufficient_evidence');
  assert.equal(await review(undefined,undefined,100,'USD'),'insufficient_evidence');
  assert.equal(await review(undefined,undefined,100,'ILS',false),'insufficient_evidence');
  console.log('PASS 12 parallel HTTP deliveries in two encodings -> one private row, keyed reconciliation');
  await send({...sample,statusCode:'1'},200);
  await count(2);
  assert.equal(await review(),'multiple_candidates');
  console.log('PASS private read-only ledger review: wrong evidence, missing, single and ambiguous matches');
  console.log('PASS changed status kept separate, original intact');
  await sql`create function public.fail_commit() returns trigger language plpgsql as $$
    begin raise exception 'deliberate deferred error'; end $$`;
  await sql`create constraint trigger fail_commit after insert on kh_grow_private.pending
    deferrable initially deferred for each row execute function public.fail_commit()`;
  const retry = {...example,data:{...example.data,paymentLinkId:'3228720'}};
  await send(retry,503);
  await count(2);
  await sql`drop trigger fail_commit on kh_grow_private.pending`;
  await send(retry,200);
  await send(retry,200);
  await count(3);
  console.log('PASS forced COMMIT failure -> 503, rollback, retry twice -> one new row');
  await sql`insert into kh_grow_private.pending(page_id, transaction_tag, event_tag, field_names, signature_header_present)
    select 3228720, repeat('a',64), lpad(i::text,64,'0'), array['paymentLinkId','transactionId'],false
    from generate_series(1,4997) i`;
  await send({...sample, transactionId:'99887766'},503);
  await send(retry,200);
  await count(5000);
  console.log('PASS full inbox rejects new writes, accepts committed duplicate only');
  process.env.GROW_PENDING_INGEST='page-review-v2';
  route = (await import('../../api/grow/fundraising.js?review')).default;
  const data = {...example.data, paymentLinkId:'3228720', asmachta:'012345', paymentDate:'21/12/26',
    transactionToken:'NO_PRIVATE_TEXT',payerPhone:'NO_PRIVATE_TEXT'};
  const report = {...example,data};
  const query = await readFile(new URL('../../scripts/grow-unassigned-review.sql',import.meta.url),'utf8');
  const approval = code => JSON.stringify({'מספר אישור אשראי':code});
  const evidence = [null,approval('012345'),'2026-12-21','3228720',100,'ILS',true,true];
  async function compare(overrides = {}) {
    const [result] = await sql.unsafe(query,Object.assign([...evidence],overrides));
    return result.result;
  }
  await send(report,503);
  await assert.rejects(sql`update kh_grow_private.writer_control set allow_unassigned=true`, {code:'23514'});
  await sql`update kh_grow_private.writer_control set allow_pending=false,allow_unassigned=true`;
  await assert.rejects(limited`select * from kh_grow_private.unassigned`,{code:'42501'});
  await assert.rejects(limited`delete from kh_grow_private.unassigned`,{code:'42501'});
  assert.equal((await limited`select public.kh_grow_review_v1('{}',repeat('0',64)) as r`)[0].r,'denied');
  await send({...example,data:{...data,paymentLinkId:undefined}},422);
  await send({...example,data:{...data,paymentLinkId:'2'}},422);
  assert.equal(await checkPageReview(closed),false);
  for (const page of [undefined, 1]) {
    const message = JSON.stringify({aud:'kh-grow-page-review-v2',mode:'page-review',page,
      iat:Math.floor(Date.now()/1000),tx:'a'.repeat(64),ref:'b'.repeat(64),event:'c'.repeat(64)});
    const mac = createHmac('sha256',process.env.GROW_WRITER_KEY).update(message).digest('hex');
    assert.equal((await limited`select public.kh_grow_review_v1(${message},${mac}) as r`)[0].r,'denied');
  }
  await send({...example,data:{...data,paymentDate:'31/02/26'}},422);
  await send({...example,data:{...data,currency:'USD'}},422);
  await send({...example,data:{...data,transactionId:undefined}},422);
  await sql`create constraint trigger fail_commit after insert on kh_grow_private.unassigned
    deferrable initially deferred for each row execute function public.fail_commit()`;
  await send(report,503);
  assert.equal(await compare(),'no_delivery');
  await sql`drop trigger fail_commit on kh_grow_private.unassigned`;
  await Promise.all(Array.from({length:12},()=>send(report,200)));
  const unassigned=await sql`select * from kh_grow_private.unassigned`;
  assert.equal(unassigned.length,1);
  assert.deepEqual(Object.keys(unassigned[0]).sort(),['event_tag','received_at','ref_tag','tx_tag']);
  assert.equal(await compare(),'approval_candidate');
  assert.equal(await compare({0:'1234567'}),'transaction_candidate');
  assert.equal(await compare({0:'999'}),'conflicting_ids');
  assert.equal(await compare({1:approval('12345')}),'no_delivery');
  assert.equal(await compare({2:'2026-12-20'}),'no_delivery');
  for (const bad of [{'מספר אסמכתא':'012345'}, {'מספר אישור אשראי':12345},
       {'מספר אישור אשראי':'012345','מספר אסמכתא':'999'}]) {
    assert.equal(await compare({1:JSON.stringify(bad)}),'insufficient_evidence');
  }
  for (const changes of [{1:null},{3:'0'},{4:200},{5:'USD'},{6:false},{7:false}]) {
    assert.equal(await compare(changes),'insufficient_evidence');
  }
  await send({...example,data:{...data,transactionId:'1234568',sum:'1.20'}},200);
  assert.equal(await compare(),'approval_candidate');
  await send({...example,data:{...data,transactionId:'1234569',sum:'1.00'}},200);
  assert.equal(await compare(),'ambiguous');
  await count(5000);
  await sql`insert into kh_grow_private.unassigned(event_tag,tx_tag)
    select lpad(i::text,64,'0'),repeat('a',64) from generate_series(1,497) i`;
  await send({...example,data:{...data,transactionId:'1999999'}},503);
  await send(report,200);
  await sql`update kh_grow_private.writer_control set allow_unassigned=false`;
  await send(report,503);
  console.log('PASS page-only approval comparison, synthetic rollback, retries, commit failure, duplicate approval and gate closure');
  await checkSettlement(sql,limited,process.env);
} finally {
  server.close();
  await Promise.all([sql.end(),limited.end()]);
}
