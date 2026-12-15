import {actions,validEvent} from './audit-events.mjs';
if(document.body.dataset.ssAnalysis==='staging' && typeof globalThis.crypto?.randomUUID==='function'){
 try{install();}catch{ /* Storage unavailable. Leave the optional controls hidden. */ }
}

function install(){
 const get=id=>document.getElementById(id);
 const opt=get('auditOpt'),test=get('auditTest'),status=get('auditStatus');
 const report=get('auditReport');
 const pref='ps-drive-v1:device', prefix='ps-drive-v1:pending:';
 const session=crypto.randomUUID();
 let busy=false;
 function refresh(){
  opt.checked=Boolean(localStorage.getItem(pref));
  test.disabled=!opt.checked||busy;
  if(report)report.disabled=test.disabled;
 }
 function pending(){
  return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort();
 }
 const mark='ps-drive-v2:active';
 let active;
 function record(action,metrics={}){

  try{
   const device=localStorage.getItem(pref);
   if(!device||!actions.has(action))return;
   const at=Date.now();
   const screen=document.body.dataset.psStage;
   const details={online:globalThis.navigator?.onLine!==false,screen:['analysis','edit','export'].includes(screen)?screen:'other'};
   if(action==='OPEN'||action==='MANUAL_TEST'){
    const ua=globalThis.navigator?.userAgent||'';
    const os=ua.match(/(Android|Windows NT|OS|Mac OS X)[ _](\d+)/);
    const browser=ua.match(/(Edg|EdgiOS|EdgA|Firefox|FxiOS)\/(\d+)/)||ua.match(/(Chrome|CriOS|Version)\/(\d+)/);
    details.os=({'OS':'iOS','Mac OS X':'macOS','Windows NT':'Windows','Android':'Android'})[os?.[1]]||'Other';
    details.browser=({Version:'Safari',Chrome:'Chrome',CriOS:'Chrome',Firefox:'Firefox',FxiOS:'Firefox',Edg:'Edge',EdgiOS:'Edge',EdgA:'Edge'})[browser?.[1]]||'Other';
    if(os)details.osMajor=Math.min(999,+os[2]);
    if(browser)details.browserMajor=Math.min(999,+browser[2]);
   }
   details.release=document.body.dataset.auditRelease||'unknown';
   if(['EXPORT_START','AI_START','BATCH_START'].includes(action)){
    active={at,device,kind:action==='EXPORT_START'?'EXPORT':'AI'};
    try{sessionStorage.setItem(mark,JSON.stringify(active));}catch{}
   }
   const terminal=/^(EXPORT_(OK|ERROR|CANCEL)|AI_(OK|ERROR)|BATCH_(COMPLETE|ERRORS|CANCEL))$/.test(action);
   if(terminal && active?.device===device && active.kind===(action.startsWith('EXPORT')?'EXPORT':'AI')){
    details.ms=Math.min(86400000,Math.max(0,at-active.at));
    active=null;
    try{sessionStorage.removeItem(mark);}catch{}
   }
   for(const key of ['seconds','mb','percent','count']){
    if(Number.isFinite(metrics[key]))details[key]=Math.round(metrics[key]);
   }
   if(metrics.error)details.error=['AbortError','NetworkError','QuotaExceededError','NotSupportedError','NotReadableError','TimeoutError'].includes(metrics.error)?metrics.error:'Other';
   const row={id:crypto.randomUUID(),device,session,action,at,details};
   if(!validEvent(row))return;
   const keys=pending();
   while(keys.length>=100)localStorage.removeItem(keys.shift());
   const key=prefix+row.at+':'+row.id;
   localStorage.setItem(key,JSON.stringify(row));
   status.textContent='送信待ち '+(keys.length+1)+'件';
   return key;
  }catch{status.textContent='端末に記録できませんでした';}
 }
 async function flush(priority){
  if(busy)return;
  busy=true;
  try{
   refresh();
   if(!opt.checked)return;
   const queue=pending();
   const reporting=typeof priority==='string' && queue.includes(priority);
   const keys=reporting?queue.slice(-25):queue.slice(0,25);
   if(reporting&&!keys.includes(priority))keys[0]=priority;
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
   status.textContent=(reporting?'不具合を報告しました。':'')+'保存済み '+keys.length+'件・送信待ち '+pending().length+'件';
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
    active=null;
    try{sessionStorage.removeItem(mark);}catch{}
    pending().forEach(k=>localStorage.removeItem(k));
    status.textContent='停止中';
   }
   refresh();
  }catch{status.textContent='端末の保存設定を確認してください';}
 };
 if(report)report.onclick=()=>{
  if(report.disabled||!window.confirm('不具合の発生時刻と直近の未送信ログを管理者に送りますか？'))return;
  const key=record('BUG_REPORT');
  if(key)flush(key);
 };
 test.onclick=()=>{record('MANUAL_TEST');flush();};
 for(const [id,action] of Object.entries({geminiMainRun:'AI_CLICK',geminiMainBatch:'AI_BATCH_CLICK',
    ssInlinePreview:'SS_PREVIEW_CLICK',ssInlineInspect:'SS_INSPECT_CLICK'})){
  get(id)?.addEventListener('click',()=>record(action),true);
 }
 get('fileInput')?.addEventListener('change',e=>{const files=Array.from(e.target.files||[]);
  if(files.length)record('FILES_SELECTED',{count:files.length,mb:files.reduce((n,f)=>n+f.size,0)/1048576});},true);
 window.addEventListener('ps-audit',e=>typeof e.detail==='string'?record(e.detail):record(e.detail?.action,e.detail));
 window.addEventListener('error',()=>record('JS_ERROR'));
 window.addEventListener('storage',e=>{if(e.key===pref)refresh();});
 window.addEventListener('online',()=>{record('ONLINE');flush();});
 window.addEventListener('offline',()=>record('OFFLINE'));
 try{
  const last=JSON.parse(sessionStorage.getItem(mark)||'null');
  sessionStorage.removeItem(mark);
  if(last && last.device===localStorage.getItem(pref))record(last.kind==='EXPORT'?'EXPORT_INCOMPLETE':'AI_INCOMPLETE');
 }catch{}
 document.addEventListener('visibilitychange',()=>{if(document.hidden)flush();});
 setInterval(flush,60000);
 record('OPEN');
 flush();
}

