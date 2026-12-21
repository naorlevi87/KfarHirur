import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { generateKeyPairSync,randomBytes,sign } from 'node:crypto';
import { checkout } from '../src/data/fundraising/checkout.js';
import { pageReportHandler } from '../server/grow/signedPage.js';
import { bindingFor } from '../server/grow/settlement.js';
import { destination,project } from '../server/grow/pageReport.js';
import { sendPageReport } from '../server/grow/reportSender.js';

const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const profile={checkout,account:'fixture',page:'page-a'};
const row={account:'fixture',page:'page-a',transaction:'sample-1',date:'2020-12-03',
  currency:'ILS',netAgorot:1270,state:'paid',test:false};
const secret=randomBytes(32).toString('hex');
const env={VERCEL_ENV:'production',GROW_REPORT_PUBLIC_KEY:publicKey.export({format:'der',type:'spki'}).toString('base64'),
  GROW_MATCH_KEY:secret,GROW_WRITER_KEY:randomBytes(32).toString('hex'),
  GROW_VERIFIED_SCOPE:bindingFor(secret,profile.account,profile.page,checkout),
  VITE_SUPABASE_URL:'https://exampleexampleexampl.supabase.co',VITE_SUPABASE_ANON_KEY:'fixture'};
const path=new URL(destination).pathname;
const now=()=>Math.floor(Date.now()/1000);
async function call(body,{cfg=env,key=privateKey,header,url=path,host='www.kfarhirur.com',mime='application/json',method='POST'}={}) {
  const req=Readable.from([Buffer.from(body)]);
  const signature=header??sign(null,Buffer.from(body),key).toString('base64url');
  Object.assign(req,{url,method,headers:{host,'content-type':mime,'x-kh-report-signature':signature}});
  const res={setHeader(){},end(value){assert.equal(value,undefined)}};
  await pageReportHandler(cfg)(req,res);
  return {status:res.statusCode,unread:!req.readableEnded};
}

test('disabled and wrong routes never consume the body or accept a secret in the URL',async()=>{
  const body=project(row,now());
  for(const change of [{VERCEL_ENV:'preview'},{GROW_VERIFIED_SCOPE:null},{GROW_REPORT_PUBLIC_KEY:'invalid'},
    {GROW_DIAGNOSTIC_WINDOW:'on'},{GROW_PENDING_INGEST:'pending-v1'}]) {
    assert.deepEqual(await call(body,{cfg:{...env,...change}}),{status:404,unread:true});
  }
  for(const args of [{url:path+'?id=x'},{url:path+'/anything'},{host:'other.invalid'}]){
    assert.deepEqual(await call(body,args),{status:404,unread:true});
  }
  assert.equal((await call(body,{method:'GET'})).status,405);
  assert.equal((await call(body,{mime:'text/plain'})).status,415);
  assert.equal((await call('x'.repeat(1025))).status,413);
});

test('neither Grow notice format is signed evidence, even with a claimed page or secret field',async()=>{
  for(const notice of [
    {webhookKey:'example',transactionCode:'sample',paymentSum:1},
    {status:'1',data:{status:'שולם',statusCode:'2',transactionTypeId:'1',sum:'1',transactionId:'123',
      paymentLinkProcessId:'3228720',paymentLinkId:'3228720',paymentDate:'1/4/25'}}
  ]) {
    const body=JSON.stringify(notice);
    assert.deepEqual(await call(body,{header:''}),{status:403,unread:true});
    assert.equal((await call(body)).status,422);
  }
});

test('signature, time, destination, checkout and verified account/page are independent gates',async()=>{
  const body=project(row,now());
  const header=sign(null,Buffer.from(body),privateKey).toString('base64url');
  assert.equal((await call(body.replace('1270','1290'),{header})).status,403);
  assert.equal((await call(body,{key:generateKeyPairSync('ed25519').privateKey})).status,403);
  for(const b of [project(row,now()-100),project(row,now()+60),body.replace(destination,'different'),
      body.replace(checkout,'another'),body.replace('page-a','page-b'),body.replace('fixture','other'),
      body.replace('1270','1270.0000000000000000000001'),body.replace('ILS','USD'),body.replace('false','true')]){
    assert.equal((await call(b)).status,422);
  }
});

test('import preflights all rows, rejects extra fields, duplicate transaction and changed page before posting',async()=>{
  const never=async()=>assert.fail('unexpected network');
  for (const change of [{page:'wrong'},{account:'wrong'},{netAgorot:-1},{currency:'EUR'},
      {test:true},{state:'pending'},{customer:'private'},{transaction:'sample-1'}]) {
    assert.equal(await sendPageReport(profile,[row,{...row,transaction:'sample-2',...change}],privateKey,never),'invalid');
  }
  assert.equal(await sendPageReport({...profile,checkout:'wrong'},[row],privateKey,never),'disabled');
});

test('only signed verified facts reach the private writer; failures receive no acknowledgement',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url.pathname,'/rest/v1/rpc/kh_grow_settle_v1');
    const record=JSON.parse(JSON.parse(opts.body).message);
    assert.deepEqual(Object.keys(record).sort(),['aud','binding','day','iat','minor','state','tx']);
    assert.equal(record.minor,1270);
    assert.match(record.tx,/^[a-f0-9]{64}$/);
    return Response.json('stored');
  });
  const send=()=>sendPageReport(profile,[row],privateKey,async(url,opts)=>{
    assert.equal(url,destination);
    assert.equal(opts.redirect,'error');
    return call(opts.body,{header:opts.headers['x-kh-report-signature']});
  });
  assert.equal(await send(),'complete');
  assert.equal(mock.mock.callCount(),1);
  mock.mock.mockImplementation(async()=>Response.json('disabled'));
  assert.equal(await send(),'incomplete');
  mock.mock.mockImplementation(async()=>{throw Error('sensitive')});
  assert.equal(await send(),'incomplete');
});
