import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomBytes, createHash } from 'node:crypto';
import { createProbe } from '../server/grow/probe.js';
import { inspectDelivery } from '../server/grow/schema.js';

const hash = s => createHash('sha256').update(s).digest('hex');
const ref = randomBytes(24).toString('hex'), secret = randomBytes(32).toString('hex');
const auth = {authorization:'Bearer ' + secret};
const host = 'www.kfarhirur.com';
const body = '{"data":{"transactionId":"never-store-this","payerName":"secretname","transactionToken":"secret","sum":90,"unknown":4,"paymentLinkId":"3228720"}}';
function setup(mode='synthetic') {
  let time = 1000;
  const saved = new Map();
  const cache = () => ({
    get: k => saved.get(k), delete: k => saved.delete(k),
    set: (k,v,o) => {assert.ok(o.ttl > 0 && o.ttl <= 600); saved.set(k,v);},
  });
  const window = {from:time, until:time + 600000, refDigest:hash(ref), operatorDigest:hash(secret), mode};
  const probe = createProbe({window,cache,now:()=>time});
  async function run(method, headers={}, content=body, marker=ref) {
    const req = Readable.from([Buffer.from(content)]);
    Object.assign(req, {method, headers:{host, 'content-type':'application/json', 'x-kh-simulation':'1', ...headers},url:'/api/grow/diagnostic?ref='+marker});
    const res = {setHeader(){},end(s){this.data=JSON.parse(s);}};
    await probe(req,res);
    assert.equal(res.data.verified,false);
    assert.equal(res.data.counted,false);
    return {status:res.statusCode, ...res.data};
  }
  return {run, saved, advance:ms=>{time+=ms;},window};
}
test('closed by default, operator only, wrong marker, wrong host and unmarked real request',async()=>{
  const {run}=setup();
  assert.equal((await run('POST')).status,410);
  assert.equal((await run('PUT')).status,403);
  assert.equal((await run('PUT',auth)).status,200);
  assert.equal((await run('GET')).status,403);
  assert.equal((await run('POST',{},body,'0'.repeat(48))).status,404);
  assert.equal((await run('POST',{host:'other.invalid'})).status,404);
  assert.equal((await run('POST',{'x-kh-simulation':''})).status,403);
});
test('only fixed names and receipt are retained, never values or random fields',async()=>{
  const {run,saved}=setup();
  await run('PUT',auth);
  const result=await run('POST');
  assert.equal(result.status,200);
  assert.deepEqual((await run('GET',auth)).report,{received:true,format:'json',fields:['transactionId','paymentLinkId','sum']});
  assert.doesNotMatch(JSON.stringify([...saved])+JSON.stringify(result),/never-store|payerName|secret|90,|transactionToken|unknown/);
});
test('form and multipart ignore private data and reject page mismatch',async()=>{
  const {run}=setup('observed');
  await run('PUT',auth);
  assert.equal((await run('POST',{'content-type':'application/x-www-form-urlencoded'},'data%5Bsum%5D=1&payerPhone=no')).status,200);
  assert.deepEqual((await run('GET',auth)).report.fields,['sum']);
  const data=new FormData();data.set('transactionId','private');data.set('cardSuffix','0000');
  const form=new Response(data);
  assert.equal((await run('POST',{'content-type':form.headers.get('content-type')},await form.text())).status,200);
  assert.deepEqual((await run('GET',auth)).report.fields,['transactionId']);
  assert.equal((await run('POST',{},'{"paymentLinkId":"0","transactionId":"test"}')).status,422);
});
test('size, invalid schema and type limits apply even without content length',async()=>{
  const {run}=setup(); await run('PUT',auth);
  assert.equal((await run('POST',{},'a'.repeat(16385))).status,413);
  assert.equal((await run('POST',{'content-length':'16385'})).status,413);
  assert.equal((await run('POST',{},'{}')).status,422);
  assert.equal((await run('POST',{},'{')).status,400);
  assert.equal((await run('POST',{'content-type':'text/html'})).status,415);
  const req=Readable.from([Buffer.alloc(10000),Buffer.alloc(10000)]);
  req.headers={'content-type':'application/json'};
  await assert.rejects(inspectDelivery(req),{code:413});
});
test('request ceiling reached and manual revoke erases the report and blocks replay',async()=>{
  const {run,saved}=setup();await run('PUT',auth);
  for(let i=0;i<10;i++)assert.equal((await run('POST')).status,200);
  assert.equal((await run('POST')).status,429);
  assert.equal((await run('DELETE',auth)).status,200);
  assert.equal((await run('POST')).status,410);
  assert.equal((await run('GET',auth)).status,410);
  assert.equal((await run('PUT',auth)).status,409);
  assert.equal(saved.has(hash(ref)+':report'),false);
});
test('hard cutoff beats cached state, even if TTL cleanup is delayed',async()=>{
  const {run,advance,window}=setup();await run('PUT',auth);
  advance(600000);
  assert.equal((await run('POST')).status,410);
  assert.equal((await run('GET',auth)).status,410);
  window.until+=60000;
  assert.equal((await run('POST')).status,410);
});
test('revocation during streaming prevents storage', async()=>{
  const {run,saved}=setup();await run('PUT',auth);
  const pending=run('POST');
  await run('DELETE',auth);
  assert.equal((await pending).status,410);
  assert.equal(saved.has(hash(ref)+':report'),false);
});
