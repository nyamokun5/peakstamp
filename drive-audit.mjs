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
 const notice=get('auditNotice'),choice='ps-drive-v3:choice';
 let busy=false,timer,shown=false;
 function enabled(){
  return localStorage.getItem(choice)!=='off' && localStorage.getItem(pref);
 }
 function refresh(){
  opt.checked=Boolean(enabled());
  get('auditState').textContent=opt.checked?' · オン':' · 停止中';
  notice.hidden=!opt.checked||localStorage.getItem(choice)==='on';
  if(!opt.checked)status.textContent='停止中';
  test.disabled=!opt.checked||busy||!notice.hidden;
  if(report)report.disabled=test.disabled;
 }
 function pending(){
  return Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort();
 }
 const mark='ps-drive-v2:active';
 let active;
 function record(action,metrics={}){

  try{
   const device=enabled();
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
   if(!opt.checked||!notice.hidden)return;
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
 function dismiss(){
  if(!enabled()||notice.hidden)return;
  localStorage.setItem(choice,'on');
  refresh();
  flush();
 }
 const guide=get('firstRunOverlay');
 function canRead(){
  if(document.hidden||notice.hidden||guide&&!guide.hidden)return false;
  const box=get('auditStop').getBoundingClientRect?.();
  if(!box||(box.top>=0&&box.bottom<=window.innerHeight))shown=true;
  return shown;
 }
 function schedule(){
  clearTimeout(timer);
  if(canRead())timer=setTimeout(()=>{if(canRead())dismiss()},60000);
 }
 if(guide)new MutationObserver(schedule).observe(guide,{attributes:true,attributeFilter:['hidden']});
 if(typeof IntersectionObserver==='function')new IntersectionObserver(schedule,{threshold:1}).observe(get('auditStop'));
 get('auditDismiss').onclick=dismiss;
 get('auditStop').onclick=()=>{opt.checked=false;opt.onchange()};
 get('driveAudit').hidden=false;
 opt.onchange=()=>{
  try{
   if(opt.checked){
    localStorage.setItem(pref,crypto.randomUUID());
    localStorage.setItem(choice,'on');
    record('OPEN');
   }else{
    localStorage.removeItem(pref);
    pending().forEach(k=>localStorage.removeItem(k));
    localStorage.setItem(choice,'off');
    active=null;
    try{sessionStorage.removeItem(mark);}catch{}
    status.textContent='停止中';
   }
   refresh();schedule();
  }catch{status.textContent='端末の保存設定を確認してください';}
 };
 if(localStorage.getItem(choice)===null&&!localStorage.getItem(pref)){
  localStorage.setItem(pref,crypto.randomUUID());
 }
 refresh();schedule();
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
 window.addEventListener('storage',e=>{if(!e.key||e.key===pref||e.key===choice){refresh();schedule()}});
 window.addEventListener('online',()=>{record('ONLINE');flush();});
 window.addEventListener('offline',()=>record('OFFLINE'));
 try{
  const last=JSON.parse(sessionStorage.getItem(mark)||'null');
  sessionStorage.removeItem(mark);
  if(last && last.device===localStorage.getItem(pref))record(last.kind==='EXPORT'?'EXPORT_INCOMPLETE':'AI_INCOMPLETE');
 }catch{}
 document.addEventListener('visibilitychange',()=>{schedule();if(document.hidden)flush();});
 setInterval(flush,60000);
 record('OPEN');
 flush();
}

