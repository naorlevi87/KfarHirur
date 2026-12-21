import { checkSignedImport } from './pageReport.mjs';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { reconcileReport } from '../../server/grow/report.js';
import assert from 'node:assert/strict';
import { bindingFor, settledId, settlementWriter } from '../../server/grow/settlement.js';

export async function checkSettlement(sql, limited, env) {

  const sample = {account:'shop-a',page:'example-page',transaction:'tx-1',date:'2020-01-02',
    currency:'ILS',state:'paid',test:false,netAgorot:5400};
  const binding = bindingFor(env.GROW_MATCH_KEY,sample.account,sample.page,checkout);
  const trial = settledId(env.GROW_MATCH_KEY,binding,'test-shekel');
  const cfg = {...env,GROW_PENDING_INGEST:'',GROW_VERIFIED_SCOPE:binding};
  const commit = settlementWriter(cfg,checkout);
  const write = changes=>commit({...sample,...changes});
  const total = async (link=checkout)=>(await limited`select public.kh_grow_total_v1(${link}) as n`)[0].n;
  const before = globalThis.fetch;
  globalThis.fetch = async (url,options) => {
    assert.equal(url.pathname,'/rest/v1/rpc/kh_grow_settle_v1');
    const {message,mac} = JSON.parse(options.body);
    assert.deepEqual(Object.keys(JSON.parse(message)).sort(),['aud','binding','day','iat','minor','state','tx']);
    assert.doesNotMatch(message,/tx-1|shop-a|example-page|test-shekel|fixture/);
    const [row] = await limited`select public.kh_grow_settle_v1(${message},${mac}) as outcome`;
    return Response.json(row.outcome);
  };
  try {
    assert.equal(settlementWriter(env,checkout),null);
    assert.equal(settlementWriter({...cfg,VERCEL_ENV:'preview'},checkout),null);
    assert.equal(settlementWriter({...cfg,GROW_PENDING_INGEST:'pending-v1'},checkout),null);
    assert.equal(await reconcileReport(env,[sample]),'disabled');
    assert.equal(await reconcileReport(cfg,[sample]),'disabled');
    assert.equal(await write(), 'disabled');
    await assert.rejects(limited`select * from kh_grow_private.settled`,{code:'42501'});
    assert.equal(await total(),null);
    await sql`insert into kh_grow_private.campaign(binding,checkout,trial_tag) values(${binding},${checkout},${trial})`;
    assert.equal(await write(),'disabled');
    await sql`update kh_grow_private.campaign set enabled=true`;
    assert.equal(await settlementWriter({...cfg,GROW_WRITER_KEY:'a'.repeat(64)},checkout)(sample),'unavailable');
    assert.equal(await settlementWriter(cfg,checkout+'1')(sample),'rejected');
    for (const change of [{currency:'USD'},{page:'other'},{account:'other'},{transaction:''},
        {state:'pending'},{state:'reversed'},{date:'2023-02-29'},{test:true},{test:undefined},
        {netAgorot:0},{netAgorot:11.2},{netAgorot:-5},{paymentDesc:'fixture'},{payerName:'fixture'}]) {
      assert.equal(await write(change),'rejected');
    }
    assert.equal(await write({transaction:'test-shekel',netAgorot:100}),'excluded');
    assert.equal((await sql`select count(*)::int n from kh_grow_private.settled`)[0].n,0);
    const results=await Promise.all(Array.from({length:12},()=>write()));
    assert.equal(results.filter(x=>x==='stored').length,1);
    assert.equal(results.filter(x=>x==='duplicate').length,11);
    assert.equal(await reconcileReport(cfg,[sample,sample]),'complete');
    assert.equal(await reconcileReport(cfg,[{...sample,page:'other'}]),'rejected');
    assert.equal(await total(),null);
    await sql`update kh_grow_private.campaign set published=true`;
    assert.equal(await total(checkout+'1'),null);
    assert.equal(Number(await total()),5400);
    assert.equal(await write({netAgorot:4900}),'conflict');
    assert.equal(await write({date:'2020-01-01'}),'conflict');
    assert.equal(await write({netAgorot:2300,state:'partial-refund'}),'reduced');
    assert.equal(await write({netAgorot:2400,state:'partial-refund'}),'conflict');
    assert.equal(await write(),'conflict');
    assert.equal(Number(await total()),2300);
    assert.equal(await write({netAgorot:0,state:'reversed'}),'reduced');
    assert.equal(await write({transaction:'tx-2',state:'reversed',netAgorot:0}),'stored');
    assert.equal(await write({transaction:'tx-2'}),'conflict');
    assert.equal(await write({transaction:'real-shekel',netAgorot:100}),'stored');
    assert.equal(Number(await total()),100);
    const rows=await sql`select * from kh_grow_private.settled`;
    assert.equal(rows.length,3);
    assert.deepEqual(Object.keys(rows[0]).sort(),['net_agorot','payment_day','transaction_tag']);
    await checkSignedImport(cfg,sample,total);
    await assert.rejects(sql`update kh_grow_private.campaign set checkout=${checkout+'1'}`);
    await sql`update kh_grow_private.campaign set published=false,enabled=false`;
    assert.equal(await total(),null);
    assert.equal(await write(),'disabled');
    console.log('PASS verified ledger: scope, privacy, 12 concurrent retries, duplicate, test exclusion, real shekel, reversals, publication gates');
  } finally {globalThis.fetch=before}
}
