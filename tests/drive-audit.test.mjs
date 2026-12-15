import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import audit from '../api/audit.js';
test('Production audit refuses extra fields, gates access and requires storage acknowledgement',async()=>{
 const old=globalThis.fetch;
 const env=process.env;
 try{
  process.env={...env,VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',PEAKSTAMP_ACCESS_CODE:'fixture-access',PROD_AUDIT_SECRET:'s'.repeat(96),PROD_AUDIT_GAS_URL:'https://script.google.com/macros/s/test/exec'};
  const row={id:randomUUID(),device:randomUUID(),session:randomUUID(),at:Date.now(),action:'KEEP'};
  const send=(r,code='fixture-access')=>audit({method:'POST',body:[r],headers:{origin:'https://nyamokun5.github.io','content-type':'application/json','x-peakstamp-access':code}},{setHeader(){},status:n=>({json:()=>n})});
  let saved=false,calls=0;
  globalThis.fetch=async(url,{body})=>{
   calls++;assert.equal(JSON.parse(body).proof,process.env.PROD_AUDIT_SECRET);
   const {payload,signature}=JSON.parse(body);
   assert.equal(signature,createHmac('sha256',process.env.PROD_AUDIT_SECRET).update(payload).digest('base64'));
   assert.deepEqual(JSON.parse(payload).rows,[row]);
   assert.ok(!body.includes('fixture-access'));
   return Response.json({ok:saved});
  };
  assert.equal(await send(row,'wrong'),401);
  assert.equal(await send({...row,name:'private'}),400);
  assert.equal(calls,0);
  assert.equal(await send(row),502);
  saved=true;
  assert.equal(await send(row),200);
  process.env.VERCEL_GIT_COMMIT_REF='other';
  assert.equal(await send(row),403);
  process.env.VERCEL_GIT_COMMIT_REF='main';process.env.VERCEL_ENV='preview';
  assert.equal(await send(row),403);
 }finally{globalThis.fetch=old;process.env=env;}
});
