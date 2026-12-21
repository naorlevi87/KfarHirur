import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { transactionTag } from '../../server/grow/inbox.js';

const { QA_PORT: port, QA_WRITER_PASSWORD: password, POSTGRES_PASSWORD } = process.env;
assert.ok(/^\d+$/.test(port) && password && POSTGRES_PASSWORD);
const local = '127.0.0.1:' + port + '/postgres';
const writer = 'postgres://kh_grow_ingest:' + password + '@' + local;
const options = { ssl: 'verify-full', max: 1 };
const sql = postgres('postgres://postgres:' + POSTGRES_PASSWORD + '@' + local, options);
const limited = postgres(writer, options);
const key = randomBytes(32);
Object.assign(process.env, {
  VERCEL_ENV: 'production', GROW_MATCH_KEY: key.toString('hex'),
  GROW_PENDING_INGEST: 'pending-v1', GROW_INBOX_DATABASE_URL: writer,
  GROW_DIAGNOSTIC_WINDOW: '',
});
const { default: handler } = await import('../../api/grow/fundraising.js');
const server = createServer(handler);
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
  await assert.rejects(limited`select kh_grow_private.enqueue(123,repeat('a',64),repeat('b',64),array['transactionId','paymentLinkId'],false)`, {code:'23514'});
  await send({...sample,paymentLinkId:undefined},422);
  await send({...sample,paymentLinkId:'999'},422);
  await send({...sample,transactionId:undefined},422);
  await count(0);
  console.log('PASS permissions, wrong page, missing identifiers, zero records');
  await Promise.all(Array.from({length:12},(_,i)=>send(i%2?{data:sample}:sample,200,i%2===0)));
  await count(1);
  const [row] = await sql`select * from kh_grow_private.pending`;
  assert.equal(row.transaction_tag,transactionTag(key,sample.transactionId));
  assert.doesNotMatch(JSON.stringify(row), /NO_PRIVATE_TEXT|481263990012|payerName|transactionToken/);
  console.log('PASS 12 parallel HTTP deliveries in two encodings -> one private row, keyed reconciliation');
  await send({...sample,statusCode:'1'},200);
  await count(2);
  console.log('PASS changed status kept separate, original intact');
  await sql`create function public.fail_commit() returns trigger language plpgsql as $$
    begin raise exception 'deliberate deferred error'; end $$`;
  await sql`create constraint trigger fail_commit after insert on kh_grow_private.pending
    deferrable initially deferred for each row execute function public.fail_commit()`;
  const retry = {...sample,transactionId:'1234567'};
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
} finally {
  server.close();
  await Promise.all([sql.end(),limited.end()]);
}
