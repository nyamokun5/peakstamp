import {timingSafeEqual,createHmac} from 'node:crypto';
export default async function audit(req,res){
 const origin='https://nyamokun5.github.io';
 const {PEAKSTAMP_ACCESS_CODE:code,PROD_AUDIT_GAS_URL:url,PROD_AUDIT_SECRET:key}=process.env;
 const reply=status=>res.status(status).json({ok:status===200});
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Vary','Origin');
 if(req.headers.origin!==origin || process.env.VERCEL_ENV!=='production'||process.env.VERCEL_GIT_COMMIT_REF!=='main')return reply(403);
 res.setHeader('Access-Control-Allow-Origin',origin);
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
 res.setHeader('Access-Control-Allow-Headers','content-type, x-peakstamp-access');
 if(req.method==='OPTIONS')return res.status(204).end();
 if(req.method!=='POST')return reply(405);
 if(!code || !(key?.length===96) || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))return reply(503);
 const input=req.headers['x-peakstamp-access'];
 if(typeof input!=='string'||Buffer.byteLength(input)!==Buffer.byteLength(code)||!timingSafeEqual(Buffer.from(input),Buffer.from(code)))return reply(401);
 const rows=req.body;
 const {validEvent}=await import('../audit-events.mjs');
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']) || !Array.isArray(rows) ||
  !rows.length || rows.length>50 || !rows.every(validEvent))return reply(400);
 const payload=JSON.stringify({issued:Date.now(),rows});
 const signature=createHmac('sha256',key).update(payload).digest('base64');
 try{
  const result=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,signature,proof:key}),signal:AbortSignal.timeout(12000)});
  return reply(result.ok && (await result.json()).ok===true?200:502);
 }catch{return reply(502);}
};
