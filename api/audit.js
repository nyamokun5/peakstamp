import {createHmac} from 'node:crypto';

// Per warm instance. No network identifiers are sent to Drive.
const buckets=new Map();
let minute=-1;
function withinLimit(req,device,key){
 const now=Math.floor(Date.now()/60000);
 if(now!==minute){minute=now;buckets.clear()}
 const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0];
 const source=createHmac('sha256',key).update(ip).digest('hex');
 for(const [id,max] of [['total',120],[source,40],[device,10]]){
  const count=buckets.get(id)||0;
  if(count>=max)return false;
  buckets.set(id,count+1);
 }
 return true;
}

export default async function audit(req,res){
 const origin='https://nyamokun5.github.io';
 const {PROD_AUDIT_GAS_URL:url,PROD_AUDIT_SECRET:key}=process.env;
 const reply=status=>res.status(status).json({ok:status===200});
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Vary','Origin');
 if(req.headers.origin!==origin || process.env.VERCEL_ENV!=='production'||process.env.VERCEL_GIT_COMMIT_REF!=='main')return reply(403);
 res.setHeader('Access-Control-Allow-Origin',origin);
 res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
 res.setHeader('Access-Control-Allow-Headers','content-type, x-peakstamp-access');
 if(req.method==='OPTIONS')return res.status(204).end();
 if(req.method!=='POST')return reply(405);
 if(!(key?.length===96) || !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))return reply(503);
 const rows=req.body;
 const {validEvent}=await import('../audit-events.mjs');
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']) || !Array.isArray(rows) ||
  !rows.length || rows.length>25 || !rows.every(r=>validEvent(r)&&r.device===rows[0].device))return reply(400);
 const issued=Date.now();
 if(!withinLimit(req,rows[0].device,key)){
  res.setHeader('Retry-After','60');
  return reply(429);
 }
 const payload=JSON.stringify({issued,rows});
 const signature=createHmac('sha256',key).update(payload).digest('base64');
 try{
  const result=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,signature,proof:key}),signal:AbortSignal.timeout(12000)});
  return reply(result.ok && (await result.json()).ok===true?200:502);
 }catch{return reply(502);}
};
