import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('TEST opt-in, offline retry, opt-out and production disabled',async()=>{
 const source=readFileSync(new URL('../drive-audit.mjs',import.meta.url),'utf8').replace(/^import .*;/,'');
 const {actions,validEvent}=await import('../audit-events.mjs');
 const ui={auditOpt:{},auditTest:{},auditStatus:{},driveAudit:{hidden:true},geminiMainAccess:{value:'fake'}};
 const storage=Object.create({getItem(k){return this[k]},setItem(k,v){this[k]=v},removeItem(k){delete this[k]}});
 let tick,ok=false;
 const calls=[];
 function storageMock(){return Object.create(Object.getPrototypeOf(storage))}
 const listeners={};
 const context={actions,validEvent,crypto,AbortSignal,localStorage:storage,
  sessionStorage:storageMock(),window:{addEventListener(k,fn){listeners[k]=fn}},document:{body:{dataset:{}},getElementById:id=>ui[id],addEventListener(){}},
  setInterval(fn){tick=fn},fetch:async(url,opts)=>{calls.push(opts.body);return Response.json({ok})}};
 vm.runInNewContext(source,context);
 assert.equal(tick,undefined);
 context.document.body.dataset.ssAnalysis='staging';
 vm.runInNewContext(source,context);
 assert.equal(Object.keys(storage).length,0);
 ui.auditOpt.checked=true;
 ui.auditOpt.onchange();
 listeners['ps-audit']({detail:{action:'VIDEO_ANALYZED',count:4,seconds:123.4,name:'private.mov'}});
 listeners['ps-audit']({detail:'EXPORT_START'});
 listeners['ps-audit']({detail:{action:'EXPORT_ERROR',error:'private.mov'}});
 listeners['ps-audit']({detail:'AI_START'});
 vm.runInNewContext(source,context);
 await tick();
 await new Promise(resolve=>setImmediate(resolve));
 const rows=JSON.parse(calls[0]);
 assert.equal(rows.find(r=>r.action==='VIDEO_ANALYZED').details.seconds,123);
 assert.equal(rows.find(r=>r.action==='EXPORT_ERROR').details.error,'Other');
 assert.ok(rows.some(r=>r.action==='AI_INCOMPLETE'));
 assert.ok(!calls[0].includes('private.mov'));
 assert.ok(rows.every(validEvent));
 ok=true;
 await tick();
 assert.equal(calls.length,2);
 assert.equal(calls[0],calls[1]);
 assert.equal(Object.keys(storage).length,1);
 ui.auditOpt.checked=false;
 ui.auditOpt.onchange();
 assert.equal(Object.keys(storage).length,0);
});
