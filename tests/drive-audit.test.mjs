import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import audit from '../api/audit.js';
test('Production audit refuses extra fields, limits anonymous writes and requires storage acknowledgement',async()=>{
 const old=globalThis.fetch,now=Date.now;
 Date.now=()=>1700000000000;
 const env=process.env;
 try{
  process.env={...env,VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',PROD_AUDIT_SECRET:'s'.repeat(96),PROD_AUDIT_GAS_URL:'https://script.google.com/macros/s/test/exec'};
  delete process.env.PEAKSTAMP_ACCESS_CODE;
  const row={id:randomUUID(),device:randomUUID(),session:randomUUID(),at:Date.now(),action:'KEEP'};
  const send=(r,origin='https://nyamokun5.github.io')=>audit({method:'POST',body:[r],headers:{origin,'content-type':'application/json'}},{setHeader(){},status:n=>({json:()=>n})});
  let saved=false,calls=0;
  globalThis.fetch=async(url,{body})=>{
   calls++;assert.equal(JSON.parse(body).proof,process.env.PROD_AUDIT_SECRET);
   const {payload,signature}=JSON.parse(body);
   assert.equal(signature,createHmac('sha256',process.env.PROD_AUDIT_SECRET).update(payload).digest('base64'));
   assert.deepEqual(JSON.parse(payload).rows,[row]);
   assert.ok(!body.includes('fixture-access'));
   return Response.json({ok:saved});
  };
  assert.equal(await send(row,'https://example.org'),403);
  assert.equal(await send({...row,name:'private'}),400);
  assert.equal(calls,0);
  assert.equal(await send(row),502);
  saved=true;
  assert.equal(await send(row),200);
  for(let i=0;i<8;i++)assert.equal(await send(row),200);
  assert.equal(await send(row),429);
  assert.equal(calls,10);
  process.env.VERCEL_GIT_COMMIT_REF='other';
  assert.equal(await send(row),403);
  process.env.VERCEL_GIT_COMMIT_REF='main';process.env.VERCEL_ENV='preview';
  assert.equal(await send(row),403);
 }finally{Date.now=now;globalThis.fetch=old;process.env=env;}
});
