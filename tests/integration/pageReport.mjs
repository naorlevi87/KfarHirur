// Exercise the production report protocol through loopback HTTP. PostgREST
// transport is mocked by the caller, but the ledger and role checks are real.
import { createServer, request } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import assert from 'node:assert/strict';
import { checkout } from '../../src/data/fundraising/checkout.js';
import { pageReportHandler } from '../../server/grow/signedPage.js';
import { sendPageReport } from '../../server/grow/reportSender.js';

export async function checkSignedImport(env, sample, total) {
  const key=generateKeyPairSync('ed25519');
  const publicKey=key.publicKey.export({type:'spki',format:'der'}).toString('base64');
  const handler=pageReportHandler({...env,GROW_REPORT_PUBLIC_KEY:publicKey});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const post=(destination,options)=>new Promise((resolve,reject)=>{
    const {hostname,pathname}=new URL(destination);
    const req=request({hostname:'127.0.0.1',port:server.address().port,method:'POST',path:pathname,
      headers:{...options.headers,host:hostname}},res=>{
      res.resume();
      res.once('end',()=>resolve({status:res.statusCode}));
    });
    req.on('error',reject);
    req.end(options.body);
  });
  const profile={checkout,account:sample.account,page:sample.page};
  const send=rows=>sendPageReport(profile,rows,key.privateKey,post);
  const trial={...sample,transaction:'test-shekel',netAgorot:100};
  const paid={...sample,transaction:'signed-example',netAgorot:1750};
  try {
    const original=Number(await total());
    for(let n=0;n<2;n++){
      assert.equal(await send([trial,paid]),'complete');
      assert.equal(Number(await total()),original+1750);
    }
    assert.equal(await send([{...paid,state:'reversed',netAgorot:0}]),'complete');
    assert.equal(Number(await total()),original);
    assert.equal(await send([paid]),'incomplete');
    assert.equal(Number(await total()),original);
    console.log('PASS signed page import via HTTP, PostgreSQL, excluded trial, replay, reversal and stale settlement');
  } finally { server.close(); }
}
