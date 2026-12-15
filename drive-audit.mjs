import {actions,validEvent} from './audit-events.mjs';
if(document.body.dataset.ssAnalysis==='staging' && typeof globalThis.crypto?.randomUUID==='function'){
 try{install();}catch{ /* Storage unavailable. Leave the optional controls hidden. */ }
}

function install(){
 const get=id=>document.getElementById(id);
 const opt=get('auditOpt'),test=get('auditTest'),status=get('auditStatus');
 const pref='ps-drive-v1:device', prefix='ps-drive-v1:pending:';
 const session=crypto.randomUUID();
 let busy=false;
 function refresh(){
  opt.checked=Boolean(localStorage.getItem(pref));
  test.disabled=!opt.checked||busy;
 }
 function pending(){
  return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort();
 }
 function record(action){
  try{
   const device=localStorage.getItem(pref);
   if(!device||!actions.has(action))return;
   const row={id:crypto.randomUUID(),device,session,action,at:Date.now()};
   const keys=pending();
   while(keys.length>=100)localStorage.removeItem(keys.shift());
   localStorage.setItem(prefix+row.at+':'+row.id,JSON.stringify(row));
   status.textContent='送信待ち '+(keys.length+1)+'件';
  }catch{status.textContent='端末に記録できませんでした';}
 }
 async function flush(){
  if(busy)return;
  busy=true;
  try{
   refresh();
   if(!opt.checked)return;
   const keys=pending().slice(0,50);
   if(!keys.length)return;
   const code=get('geminiMainAccess')?.value.trim();
   if(!code){status.textContent='送信待ち。PSアクセスコードを入力してください';return;}
   const rows=keys.map(k=>JSON.parse(localStorage.getItem(k)));
   if(!rows.every(validEvent))throw Error();
   status.textContent='送信中…';
   const result=await fetch('https://peakstamp-gemini-api-git-staging-team-opt.vercel.app/api/audit',{
    method:'POST',headers:{'Content-Type':'application/json','X-PeakStamp-Access':code},
    body:JSON.stringify(rows),signal:AbortSignal.timeout(16000)
   });
   if(result.status===503){status.textContent='接続設定待ち。端末に保留中';return;}
   if(result.status===401){status.textContent='PSアクセスコードを確認してください';return;}
   if(!result.ok || (await result.json()).ok!==true)throw Error();
   keys.forEach(k=>localStorage.removeItem(k));
   status.textContent='保存済み '+keys.length+'件・送信待ち '+pending().length+'件';
  }catch{status.textContent='保存未確認。次回再送します';}
  finally{
   busy=false;
   try{refresh();if(!opt.checked)status.textContent='停止中';}catch{}
  }
 }
 refresh();
 get('driveAudit').hidden=false;
 opt.onchange=()=>{
  try{
   if(opt.checked){
    localStorage.setItem(pref,crypto.randomUUID());
    record('OPEN');
   }else{
    localStorage.removeItem(pref);
    pending().forEach(k=>localStorage.removeItem(k));
    status.textContent='停止中';
   }
   refresh();
  }catch{status.textContent='端末の保存設定を確認してください';}
 };
 test.onclick=()=>{record('MANUAL_TEST');flush();};
 for(const [id,action] of Object.entries({geminiMainRun:'AI_CLICK',geminiMainBatch:'AI_BATCH_CLICK',
    ssInlinePreview:'SS_PREVIEW_CLICK',ssInlineInspect:'SS_INSPECT_CLICK'})){
  get(id)?.addEventListener('click',()=>record(action),true);
 }
 get('fileInput')?.addEventListener('change',e=>{if(e.target.files?.length)record('FILES_SELECTED');},true);
 window.addEventListener('ps-audit',e=>record(e.detail));
 window.addEventListener('error',()=>record('JS_ERROR'));
 window.addEventListener('storage',e=>{if(e.key===pref)refresh();});
 window.addEventListener('online',flush);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
 setInterval(flush,60000);
 record('OPEN');
 flush();
}
