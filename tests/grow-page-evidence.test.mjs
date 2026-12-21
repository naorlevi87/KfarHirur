// Isolated model only. No provider credentials, real ledger, HTTP listener or
// production import. An account-wide event is NOT a trusted payment record.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { reviewRecord } from '../server/grow/inbox.js';

const delivery = Object.freeze({
  webhookKey:'fixture-only', paymentDesc:'גיוס המונים', paymentSource:'עמוד מכירה',
  paymentSum:'12.30', paymentDate:'02/01/2000', transactionCode:'fixture-abc', paymentType:'רגיל',
});

// Simulate an independent authenticated provider lookup. No field sent by
// the caller can add to that ledger or control its scope, status or amount.
function model(trusted) {
  const key = randomBytes(32);
  const entries = new Map();
  const ingest = candidate => {
    const {transactionCode:code, paymentDate:day, paymentSum:sum} = candidate;
    if (typeof code !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(code)
        || typeof sum !== 'string' || !/^\d{1,9}(?:\.\d{1,2})?$/.test(sum)) return 'reject';
    const evidence = trusted.filter(row => row.code === code);
    if (evidence.length !== 1) return 'reject';
    const row = evidence[0];
    const [whole,fraction=''] = sum.split('.');
    const minor = Number(whole)*100 + Number(fraction.padEnd(2,'0'));
    if (row.account !== 'fixture-account' || row.page !== '3228720' || row.currency !== 'ILS'
        || row.state !== 'final-paid' || row.reversed !== false || row.test !== false
        || row.day !== day || row.agorot !== minor || minor <= 0) return 'reject';
    const tag = createHmac('sha256',key).update(JSON.stringify([row.account,row.page,code])).digest('hex');
    if (entries.has(tag)) return 'duplicate';
    entries.set(tag, {agorot:row.agorot,receivedAt:Date.now()});
    return 'accepted';
  };
  return {ingest,entries};
}

const settled = Object.freeze({code:'fixture-abc',day:'02/01/2000',account:'fixture-account',
  page:'3228720',currency:'ILS',agorot:1230,state:'final-paid',reversed:false,test:false});

test('general notification does not fit the page-bound review route, including with a claimed page',async()=>{
  for (const notification of [delivery,{...delivery,paymentLinkId:'3228720'}]) {
    const req=Readable.from([Buffer.from(JSON.stringify(notification))]);
    req.headers={'content-type':'application/json'};
    await assert.rejects(reviewRecord(req,randomBytes(32)),{code:422});
  }
});
test('synthetic ledger: source name, webhook key, page claim or unverified transaction never suffice',()=>{
  for (const rows of [[],[settled,settled],...[{page:'other'},{account:'other'},{state:'pending'},
    {test:true},{currency:'USD'},{reversed:true},{day:'01/01/2000'},{agorot:900}].map(x=>[{...settled,...x}])]) {
    const {ingest,entries}=model(rows);
    assert.equal(ingest({...delivery,paymentLinkId:'3228720',verified:true}),'reject');
    assert.equal(entries.size,0);
  }
});
test('synthetic ledger: exclude test by trusted classification, retain only amount and time under one keyed ID',()=>{
  const {ingest,entries}=model([{...settled,code:'fixture-test',agorot:100,test:true},
    {...settled,code:'fixture-real',agorot:100},settled]);
  assert.equal(ingest({...delivery,transactionCode:'fixture-test',paymentSum:'1'}),'reject');
  assert.equal(ingest({...delivery,transactionCode:'fixture-real',paymentSum:'1'}),'accepted');
  assert.equal(ingest({...delivery,paymentSum:'12.301'}),'reject');
  assert.equal(ingest(delivery),'accepted');
  assert.equal(ingest({...delivery,paymentSum:'12.3',paymentDesc:'changed'}),'duplicate');
  assert.equal(entries.size,2);
  for(const [tag,record] of entries) {
    assert.match(tag,/^[0-9a-f]{64}$/);
    assert.deepEqual(Object.keys(record),['agorot','receivedAt']);
  }
});
