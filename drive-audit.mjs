import {actions,validEvent} from './audit-events.mjs';
if(globalThis.location?.origin==='https://nyamokun5.github.io' && location.pathname.startsWith('/peakstamp/') && typeof globalThis.crypto?.randomUUID==='function'){
 try{install();}catch{ /* Storage unavailable. Leave the optional controls hidden. */ }
}

function install(){
 const get=id=>document.getElementById(id);
 const opt=get('auditOpt'),test=get('auditTest'),status=get('auditStatus');
 const report=get('auditReport');
 const pref='ps-drive-prod-v1:device', prefix='ps-drive-prod-v1:pending:';
 const session=crypto.randomUUID();
 const notice=get('auditNotice'),choice='ps-drive-prod-v3:choice';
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
 const mark='ps-drive-prod-v2:active';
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
   const terminal=/^(EXPORT_(OK|ERROR|CANCEL|INCOMPLETE)|AI_(OK|ERROR|INCOMPLETE)|BATCH_(COMPLETE|ERRORS|CANCEL))$/.test(action);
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
   const result=await fetch('https://peakstamp-gemini-api.vercel.app/api/audit',{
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
 for(const [id,action] of Object.entries({
    ssInlinePreview:'SS_PREVIEW_CLICK',ssInlineInspect:'SS_INSPECT_CLICK'})){
  get(id)?.addEventListener('click',()=>record(action),true);
 }
 // Observe public UI state only. Never add screen text or input values to an event.
 let requested='',running='',exporting=false;
 const message=()=>get('geminiMainStatus')?.textContent||'';
 document.addEventListener('click',e=>{
  const b=e.target.closest?.('button');
  if(!b||b.disabled)return;
  if(['geminiMainBatch','geminiMainRun','geminiMainForce'].includes(b.id)){
   const batch=b.id==='geminiMainBatch';
   record(batch?'AI_BATCH_CLICK':'AI_CLICK');
   if(running){record('AI_BUSY');return}
   requested=batch?'batch':'single';
   if(b.id==='geminiMainForce'||(batch&&document.querySelector('input[name="geminiBatchMode"]:checked')?.value==='all'))record('AI_REANALYSIS');
   setTimeout(()=>{
    if(!requested)return;
    requested='';
    if(message().startsWith('選んだ動画はすべてGemini解析済み'))record('AI_CACHE_REUSED');
    else if(/^(Gemini API|音声をGoogle|再解析には)/.test(message()))record('AI_BLOCKED');
   },0);
  }
  if(b.matches('.review-keep'))record('KEEP');
  if(b.matches('.review-reject'))record('REJECT');
  if(b.matches('.goal-review-video-keep'))record('GOAL_KEEP');
  if(b.matches('.goal-review-video-reject'))record('GOAL_REJECT');
 },true);
 document.addEventListener('change',e=>{
  const el=e.target;
  if(el.matches('.goal-review-time-input'))record('GOAL_TIME_EDIT');
  else if(el.matches('.goal-review-field select[aria-label^="得点者"]'))record('GOAL_SCORER_EDIT');
  else if(el.matches('.goal-review-field select[aria-label^="アシスト"]'))record('GOAL_ASSIST_EDIT');
  else if(el.closest('.goal-review-field'))record('GOAL_EDIT');
 },true);
 window.addEventListener('gemini-processing-state',()=>{
  if(!running){
   running=requested||'single';requested='';
   record(running==='batch'?'BATCH_START':'AI_START');
   return;
  }
  const batch=running==='batch',msg=message();
  running='';
  if(/^(一括)?解析を中止/.test(msg))record('BATCH_CANCEL');
  else if(batch){
   if(/^一括解析が終了しました。解析成功 \d+本／解析済みを再利用 \d+本／失敗 0本/.test(msg))record('BATCH_COMPLETE');
   else if(/^(解析失敗|一括解析が終了しました)/.test(msg))record('BATCH_ERRORS');
   else record('AI_INCOMPLETE');
  }else if(/^Gemini(解析完了|結果を救済)/.test(msg))record('AI_OK');
  else if(/^(Gemini解析エラー|iPhoneが元動画)/.test(msg))record('AI_ERROR');
  else record('AI_INCOMPLETE');
 });
 window.addEventListener('montage-export-state',e=>{
  if(e.detail?.working){exporting=true;record('EXPORT_START');return}
  if(!exporting)return;
  exporting=false;
  const error=get('montageError');
  if(error&&!error.hidden)record(error.textContent.includes('中止')?'EXPORT_CANCEL':'EXPORT_ERROR');
  else if(get('montageStatus')?.textContent.startsWith('書き出し完了'))record('EXPORT_OK');
  else record('EXPORT_INCOMPLETE');
 });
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

