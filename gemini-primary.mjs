function auditDecision(action){
 globalThis.dispatchEvent?.(new CustomEvent('ps-audit',{detail:action}));
}
import {sourceDisplayName} from './match-label.mjs?v=match1';
/**
 * Primary Gemini-only workflow: local MOV -> streamed PCM WAV -> authenticated API
 * -> on-device scene review. Never calls Whisper or acoustic peak detection.
 */
import { openVideoWavSegmenter } from './gemini-wav-stream.mjs?v=unifiedga2';
import { runGeminiFastPipeline } from './gemini-fast-pipeline.mjs?v=1';
import { runGeminiVideoBatch } from './gemini-video-batch.mjs?v=1';
import { createGeminiEta, formatGeminiEta } from './gemini-eta.mjs?v=1';
import { createGeminiFastWaveform } from './gemini-fast-waveform.mjs?v=long30';
import {usableWaveform,restoreGeminiReviewWaveform,isUnavailableFileError} from './gemini-waveform-recovery.mjs?v=long30';
import { createGeminiProgressUI } from './gemini-progress-ui.mjs?v=1';
import { updateGeminiScreenNotice } from './gemini-screen-notice.mjs?v=1';
import { parseAudioEvents } from './cloud-audio-eval.mjs?v=3';
import { mergeWavSegmentEvents, WAV_SEGMENT_VERSION } from './gemini-wav-chunks.mjs?v=unifiedga2';
import { videoMatchup } from './video-matchup.mjs?v=4';
import { createGoalDrafts } from './goal-stats.mjs?v=goalprefill1';
import { buildAnalysisDiagnostic,buildBatchAnalysisDiagnostic } from './gemini-diagnostics.mjs?v=3';

// Verified owner project: Vercel production domain for nyamokun5/peakstamp.
const API_ENDPOINT = location.hostname==='peakstamp-ss-stage-nyamokun5.pages.dev'
 ? 'https://peakstamp-gemini-api-git-staging-team-opt.vercel.app/api/gemini-audio'
 : 'https://peakstamp-gemini-api.vercel.app/api/gemini-audio';
const MAX_AUDIO_BYTES = 2_900_000;
const CACHE_KEY = 'peakstamp_gemini_primary_json_v1';
const SEGMENT_CACHE_KEY='peakstamp_gemini_wav_segments_v1';
const WAVEFORM_CACHE_KEY='peakstamp_gemini_preview_waveform_v1';
function cachedWaveform(source){
 try{
  const x=JSON.parse(localStorage.getItem(WAVEFORM_CACHE_KEY+'::'+fileKey(source))||'null');
  return usableWaveform(x)?x:null;
 }catch{return null;}
}
function saveWaveform(source,decoded){
 if(!usableWaveform(decoded)||decoded.waveformUnavailable)return;
 try{
  localStorage.setItem(WAVEFORM_CACHE_KEY+'::'+fileKey(source),
   JSON.stringify({duration:decoded.duration,bins:decoded.bins}));
 }catch{/* iPhone storage may be full; review can still continue. */}
}
const segmentCacheId=source=>fileKey(source)+'::'+WAV_SEGMENT_VERSION;
function getSavedChunks(source){
 try{return JSON.parse(localStorage.getItem(SEGMENT_CACHE_KEY+'::'+segmentCacheId(source))||'{}');}
 catch(_){return {};}
}
function saveChunk(source,range,answer){
 try{
  const key=SEGMENT_CACHE_KEY+'::'+segmentCacheId(source);
  const cache=getSavedChunks(source);
  cache[range.startSeconds+':'+range.durationSeconds]={
   startSeconds:range.startSeconds,events:answer.events,utterances:answer.utterances,unifiedGoalCalls:answer?.meta?.unifiedGoalCalls===true,
   model:answer?.meta?.model||'unknown',promptRevision:answer?.meta?.promptRevision||null
  };
  localStorage.setItem(key,JSON.stringify(cache));
 }catch(_){/* Private Safari/limited storage; processing still continues. */}
}
const $ = id => document.getElementById(id);
let selected = 0, processing = false, generation = 0, abortController = null;
let activeBatchStep = null, lastBatchSources = '';
const fileKey = source => [
 source?.file?.name || '', source?.file?.size || 0, source?.file?.lastModified || 0
].join('::');
function cachedResult(source) {
 try {
  const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  const obj = all[fileKey(source)];
  return obj?.events && Array.isArray(obj.events) ? obj : null;
 } catch (_) { return null; }
}
function saveResult(source, response) {
 try {
  const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  all[fileKey(source)] = response;
  const keys = Object.keys(all);
  if (keys.length > 12) for(const key of keys.slice(0,keys.length-12)) delete all[key];
  localStorage.setItem(CACHE_KEY, JSON.stringify(all));
 } catch (_) { /* Safari private browsing or storage quota. */ }
}
function status(message) {
 const el = $('geminiMainStatus');
 if (el) el.textContent = activeBatchStep && message
   ? '動画 '+(activeBatchStep.index+1)+'/'+activeBatchStep.total+
     ' · '+activeBatchStep.name+' — '+message : message;
}
function refreshBatchProgress({processed=0,total=0,index=0,video=null,phase='starting',
 success=0,skipped=0,failures=0}={}) {
 const root=$('geminiBatchProgress');
 if(!root)return;
 root.hidden=false;
 const percentage=total?Math.round(100*processed/total):0;
 $('geminiBatchPercent').textContent=percentage+'%';
 $('geminiBatchBar').style.width=percentage+'%';
 root.setAttribute('aria-valuenow',String(percentage));
 const name=sourceDisplayName(video);
 $('geminiBatchLabel').textContent=phase==='starting'
   ? '動画 '+(index+1)+'/'+total+' を解析中 · '+name
   : '処理済み '+processed+'/'+total+' 本';
 $('geminiBatchDetail').textContent=
   '解析成功 '+success+'本 · 解析済み '+skipped+'本 · 失敗 '+failures+'本';
 root.classList.toggle('has-failures',failures>0);
}
function candidates(state) {
 return (state?.sources || []).filter(s=>s?.file && s?.objectUrl);
}
function selectedSource(state) {
 return candidates(state)[selected] || null;
}
function elapsed(start) { return ((performance.now()-start)/1000).toFixed(1)+'秒'; }
function blobToBase64(blob) {
 return new Promise((resolve,reject)=>{
  const reader = new FileReader();
  reader.onerror=()=>reject(Error('音声データを読み取れませんでした。'));
  reader.onabort=()=>reject(Error('音声データの読み取りをキャンセルしました。'));
  reader.onload=()=>{
   const url=String(reader.result||'');
   const delimiter=url.indexOf(',');
   if(delimiter<0)reject(Error('音声データの読み取り形式が不正です。'));
   else resolve(url.slice(delimiter+1));
  };
  reader.readAsDataURL(blob);
 });
}
export function refreshGeminiPrimary(state) {
 const picker=$('geminiMainSource'),button=$('geminiMainRun');
 const second=$('geminiMainForce');
 if(!picker||!button||!second)return;
 const sources=candidates(state);
 const signature=sources.map(fileKey).join('|');
 if(signature!==lastBatchSources){
  lastBatchSources=signature;
  const batchProgress=$('geminiBatchProgress');
  if(batchProgress)batchProgress.hidden=true;
 }
 updateGeminiScreenNotice({
  panel:$('geminiPrimaryPanel'),
  warning:$('geminiStayNotice'),
  title:$('geminiStayTitle'),
  description:$('geminiStayDescription'),
  hasSource:sources.length>0,processing
 });
 const current=picker.value;
 picker.replaceChildren();
 for(const [i,source] of sources.entries()){
  const opt=document.createElement('option');
  opt.value=String(i);
  opt.textContent=sourceDisplayName(source,i);
  picker.append(opt);
 }
 selected=Math.min(selected,Math.max(0,sources.length-1));
 if(current!=='' && Number.isInteger(Number(current)) && Number(current)>=0 && Number(current)<sources.length)
  selected=Number(current);
 picker.value=sources.length?String(selected):'';
 const source=sources[selected]||null;
 const cache=source&&cachedResult(source);
 const diagnosticCopy=$('geminiMainResultCopy');
 if(diagnosticCopy)diagnosticCopy.hidden=!(source && (cache || source.bins?.length));
 const batchButton=$('geminiMainBatch');
 if(batchButton){
  const finished=sources.filter(s=>s.analysisEngine==='gemini'&&s.bins?.length).length;
  const pending=sources.length-finished;
  batchButton.hidden=sources.length===0;
  batchButton.disabled=processing||state.working||state.exporting||state.geminiProcessing;
  batchButton.textContent=processing?'まとめて解析中…':'全'+sources.length+'本をまとめて解析 →';
 }
 picker.disabled=true;
 picker.hidden=true;
 const pickerLabel=$('geminiSourceLabel');
 if(pickerLabel)pickerLabel.hidden=true;
 button.disabled=processing||!source||state.working||state.exporting||state.geminiProcessing||(!cache && !API_ENDPOINT);
 button.classList.toggle('is-secondary',sources.length>1);
 button.hidden=sources.length>0;
 second.disabled=button.disabled;
 button.textContent=processing?'Gemini処理中…':cache?'保存済みのGemini結果を復元':
   (!API_ENDPOINT?'Gemini APIサーバー接続待ち':
    sources.length>1?'選択中の1本だけ解析':'Geminiで音声解析する →');
 second.hidden=true;
 $('geminiMainCancel').hidden=!processing;
 const sourceHelp=$('geminiMainFileHelp');
 if(sourceHelp){
  const isLegacy=Boolean(cache&&(cache.meta?.unifiedGoalCalls!==true || !Array.isArray(cache.utterances)));
  sourceHelp.textContent=isLegacy
   ? 'この動画は旧方式の解析済みです。ゴール・アシストもまとめて検出するには「Geminiで再解析」が必要です（追加料金が発生する場合があります）。'
   : source&&sources.length>1?'選択中：'+sourceDisplayName(source):'';
  sourceHelp.hidden=!isLegacy&&(!source||sources.length<2);
 }
 if(!API_ENDPOINT && !cache && !processing){
  status('現在はAPIサーバーのデプロイ権限とGemini APIキーの設定待ちです。手動解析は「旧Gemini手動比較」から継続できます。');
 }
}
async function callApi(audio,duration,access,signal,format='m4a') {
 if(audio.bytes>MAX_AUDIO_BYTES)
  throw Error('音声ファイルが2.9MBを超えました。');
 const base64=await blobToBase64(audio.blob);
 if(signal.aborted)throw Error('解析をキャンセルしました。');
 const response=await fetch(API_ENDPOINT,{
  method:'POST',mode:'cors',signal,
  headers:{'Content-Type':'application/json','X-PeakStamp-Access':access},
  body:JSON.stringify({audioBase64:base64,durationSeconds:duration,audioFormat:format})
 });
 let result=null;
 try{result=await response.json();}catch(_){}
 if(!response.ok)throw Error(result?.error||('Geminiサーバーの応答エラー HTTP '+response.status));
 if(!result || !Array.isArray(result.events))
  throw Error('Geminiからの候補データを読み取れませんでした。');
 return result;
}
const ACCESS_SESSION_KEY='peakstamp_gemini_access_tab_v1';
const ACCESS_DEVICE_KEY='peakstamp_gemini_access_device_v1';
const ACCESS_TTL_MS=4*60*60*1000;
function restoreAccess(){
 try{
  const value=JSON.parse(sessionStorage.getItem(ACCESS_SESSION_KEY)||'null');
  if(value&&typeof value.code==='string'&&value.code&&value.expiresAt>Date.now()&&value.expiresAt<=Date.now()+ACCESS_TTL_MS)return value.code;
  sessionStorage.removeItem(ACCESS_SESSION_KEY);
 }catch{}
 return '';
}
function saveAccess(code){
 try{if(code)sessionStorage.setItem(ACCESS_SESSION_KEY,JSON.stringify({code,expiresAt:Date.now()+ACCESS_TTL_MS}));
 else sessionStorage.removeItem(ACCESS_SESSION_KEY);}catch{}
}
export function initGeminiPrimary(state,{decodeAudio,commitResults,onComplete=()=>{}}) {
 if(!$('geminiMainRun')||typeof decodeAudio!=='function'||typeof commitResults!=='function')return;
 const accessField=$('geminiMainAccess');
 const deviceSave=$('geminiRememberDevice');
 let savedDevice='';try{savedDevice=localStorage.getItem(ACCESS_DEVICE_KEY)||''}catch{}
 accessField.value=savedDevice||restoreAccess();
 if(deviceSave)deviceSave.checked=Boolean(savedDevice);
 const persistAccess=()=>{
  const value=accessField.value.trim();saveAccess(value);
  try{if(deviceSave?.checked&&value)localStorage.setItem(ACCESS_DEVICE_KEY,value);
   else localStorage.removeItem(ACCESS_DEVICE_KEY)}catch{}
 };
 accessField.addEventListener('change',persistAccess);
 deviceSave?.addEventListener('change',persistAccess);
 const progressUI=createGeminiProgressUI();
 const eta=createGeminiEta();
 let inBatch=false;
 const approx=seconds=>{
  const rounded=formatGeminiEta(seconds);
  return rounded==='1分未満'?rounded:'約'+rounded;
 };
 const setCurrentEta=text=>{
  const target=$('geminiCurrentEta');
  if(target)target.textContent=text;
 };
 const renderEta=()=>{
  const estimate=eta.estimate();
  const current=$('geminiCurrentEta');
  if(current){
   current.textContent=estimate.isFinishing
     ?'残り時間：シーンを準備中'
     :estimate.currentSeconds===null
       ?'推定残り時間：計測中'
       :'推定残り時間：'+approx(estimate.currentSeconds);
  }
  const overall=$('geminiBatchEta');
  if(overall&&inBatch){
   overall.textContent=estimate.remainingFiles===0
     ?'すべての動画の処理が終了しました'
     :estimate.totalSeconds===null
       ?'全体の推定残り時間：計測中'
       :'全体の推定残り時間：'+approx(estimate.totalSeconds);
  }
 };
 const diagnosticCopy=$('geminiMainResultCopy');
 diagnosticCopy?.addEventListener('click',async()=>{
  const source=selectedSource(state),cache=source?cachedResult(source):null;
  const status=$('geminiMainCopyStatus'),fallback=$('geminiMainCopyFallback');
  if(!source || (candidates(state).length===1&&!cache&&!source.bins?.length)){
   if(status)status.textContent='この動画には保存済みの解析結果がありません。';
   return;
  }
  const videos=candidates(state);
  const report=videos.length>1
   ?buildBatchAnalysisDiagnostic(videos,cachedResult,s=>createGoalDrafts(s,window.localStorage),s=>videoMatchup(s,window.localStorage))
   :buildAnalysisDiagnostic(source,cache,createGoalDrafts(source,window.localStorage));
  if(fallback)fallback.hidden=true;
  try{
   if(!navigator.clipboard?.writeText)throw Error('Clipboard unsupported');
   await navigator.clipboard.writeText(report);
   if(status)status.textContent='診断用JSONをコピーしました。ChatGPTに貼り付けて送信してください。';
  }catch(_){
   if(fallback){fallback.value=report;fallback.hidden=false;fallback.focus();fallback.select();}
   if(status)status.textContent='自動コピーできませんでした。下のJSONを長押ししてコピーしてください。';
  }
 });
 const checkConnection=$('geminiMainCheck');
 if(checkConnection)checkConnection.addEventListener('click',async()=>{
  const access=$('geminiMainAccess').value.trim();
  if(!access){
   status('まずVercelのPEAKSTAMP_ACCESS_CODEに登録したアクセスコードを入力してください。');
   $('geminiMainAccess').focus();
   return;
  }
  const previousLabel=checkConnection.textContent;
  checkConnection.disabled=true;
  checkConnection.textContent='接続確認中…';
  status('VercelのAPIサーバーとアクセスコードを確認中。音声送信・Gemini課金はありません。');
  try{
   const controller=new AbortController();
   const timeout=setTimeout(()=>controller.abort(),18000);
   let response;
   try{
    response=await fetch(API_ENDPOINT,{method:'POST',mode:'cors',signal:controller.signal,
     headers:{'Content-Type':'application/json','X-PeakStamp-Access':access},
     body:JSON.stringify({probe:true})});
   }finally{clearTimeout(timeout);}
   let body={};
   try{body=await response.json();}catch(_){}
   const error=String(body?.error||'');
   if(response.ok && body?.ok===true && body?.ready===true && body?.googleKeyVerified===true){
    status('接続成功！Google APIキーと '+String(body.model||'Gemini')+' の利用可能状態を確認しました。音声の送信はありません。動画を選んで解析できます。');
   }else if(response.status===401){
    status('APIには到達しましたが、アクセスコードが一致しません。Vercelに設定したPEAKSTAMP_ACCESS_CODEを確認してください。');
   }else if(response.status===503){
    status('APIには到達しましたが、GEMINI_API_KEYかPEAKSTAMP_ACCESS_CODEがサーバーに反映されていません。Vercelで再デプロイしてください。');
   }else if(response.status===404){
    status('APIの公開先が見つかりません。Vercelのデプロイと/api/gemini-audioの配置を確認してください。');
   }else{
    status('API接続確認でHTTP '+response.status+'。'+(error||'APIサーバーの設定を確認してください。'));
   }
  }catch(e){
   status('APIに接続できません：'+(e?.name==='AbortError'?'時間切れです。':
    '通信またはCORSで拒否されました。')+' VercelのDeployment Protectionやデプロイ状態を確認してください。');
  }finally{
   checkConnection.disabled=false;
   checkConnection.textContent=previousLabel;
  }
 });
 const runDiagnostic=$('geminiMainDiagnostic');
 if(runDiagnostic)runDiagnostic.addEventListener('click',async()=>{
  const access=$('geminiMainAccess').value.trim();
  if(!access){
   status('まずAPIアクセスコードを入力してください。');
   $('geminiMainAccess').focus();
   return;
  }
  if(!window.confirm('音声APIの診断を行います。1秒の人工音声だけをGoogleに送信し、2回以下の短いGemini解析を行います。ごく少額のAPI料金が発生する場合があります。試合動画・会話は送信しません。続けますか？'))return;
  const original=runDiagnostic.textContent;
  runDiagnostic.disabled=true;
  runDiagnostic.textContent='音声API診断中…';
  status('テキストのみの解析と1秒の人工WAV音声を順番に確認中…');
  try{
   const controller=new AbortController();
   const timeout=setTimeout(()=>controller.abort(),80000);
   let response;
   try{
    response=await fetch(API_ENDPOINT,{method:'POST',mode:'cors',signal:controller.signal,
     headers:{'Content-Type':'application/json','X-PeakStamp-Access':access},
     body:JSON.stringify({diagnostic:'audio-compat',confirmSmallCost:true})});
   }finally{clearTimeout(timeout);}
   let body={};
   try{body=await response.json();}catch(_){}
   if(!response.ok || !body?.diagnostic){
    status('音声API診断を開始できませんでした（HTTP '+response.status+'）：'+
     String(body?.error||'接続や公開状態を確認してください。'));
    return;
   }
   const steps=(body.steps||[]).map(item=>item.name+'：'+
    (item.ok?'成功':'失敗 (HTTP '+(item.status??'接続エラー')+')'+
     (item.error?' '+item.error:''))).join(' ／ ');
   status('Gemini音声診断結果 — '+steps+'。'+String(body.conclusion||''));
  }catch(e){
   status('音声API診断の通信エラー：'+(e?.name==='AbortError'?'時間切れ':'接続できませんでした'));
  }finally{
   runDiagnostic.disabled=false;
   runDiagnostic.textContent=original;
  }
 });
 $('geminiMainSource').addEventListener('change',()=>{
  selected=Number($('geminiMainSource').value)||0;
  refreshGeminiPrimary(state);
 });
 $('geminiMainCancel').addEventListener('click',()=>{
  generation++;
  abortController?.abort();
  progressUI.fail('解析を中止しました');
  setCurrentEta('解析を中止しました');
  status('解析を中止しました。完了済み区間は次回再利用します。');
  // The running operation cleans up before a new run is permitted.
 });
 const setGeminiWorking=busy=>{
  processing=busy;
  state.geminiProcessing=busy;
  window.dispatchEvent(new Event('gemini-processing-state'));
  refreshGeminiPrimary(state);
 };
 const verifyAccess=videos=>{
  const needsApi=videos.some(video=>!cachedResult(video));
  if(needsApi && !API_ENDPOINT){
   status('Gemini APIサーバーが未設定です。');
   return null;
  }
  const access=$('geminiMainAccess').value.trim();
  if(needsApi && !access){
   status('Gemini APIアクセスコードを入力してください。コードは端末に保存しません。');
   $('geminiMainAccess').focus();
   return null;
  }
  if(needsApi && !$('geminiMainConsent').checked){
   status('音声をGoogleへ送信することへの同意をチェックしてください。');
   return null;
  }
  return access;
 };
 const analyzeOne=async({source,access,id,signal,force=false,batch=false})=>{
  const cache=force?null:cachedResult(source);
  const started=performance.now();
  const alive=()=>{
   if(signal.aborted||id!==generation)throw Error('解析を中止しました。');
   if(!state.sources.includes(source))throw Error('動画が削除されたため解析を中止しました。');
  };
  progressUI.start(cache?'保存済み結果を復元中':'音声を準備中…');
   let duration=Number(cache?.duration_seconds);
   let answer;
   let decodedDuringGemini=null;
   let geminiSeconds=0;
   let wavSeconds=0;
   let apiWaitSum=0;
   let waveformSeconds=0;
   if(cache){
    answer=cache;
    progressUI.waveform(0);
    status('保存済みのGemini結果を復元しています。APIへの再送信はありません。');
   }else{
    status('元動画のWAVを準備しながらGeminiへ最大2区間ずつ送信します…');
    const geminiStarted=performance.now();
    const segmenter=await openVideoWavSegmenter(source.file,{
     isCancelled:()=>signal.aborted||id!==generation
    });
    try{
     alive();
     duration=segmenter.durationSeconds;
     const previous=getSavedChunks(source);
     progressUI.segments(0,segmenter.ranges.length);
     eta.chunks(0,segmenter.ranges.length);
     renderEta();
     const waveform=createGeminiFastWaveform(duration);
     let waveformFailed=false;
     const completed=await runGeminiFastPipeline({
      ranges:segmenter.ranges,
      makeSegment:async range=>{
       const started=performance.now();
       try{return await segmenter.makeSegment(range);}
       finally{wavSeconds+=(performance.now()-started)/1000;}
      },
      // Reuse already decoded 16 kHz audio for the preview waveform,
      // avoiding another full MOV audio decode on a fresh run.
      onWav:async wav=>{
       if(waveformFailed)return;
       try{await waveform.add(wav);}
       catch(_){waveformFailed=true;}
      },
      request:async(wav,range)=>{
       const started=performance.now();
       try{return await callApi(wav,range.durationSeconds,access,signal,'wav');}
       finally{apiWaitSum+=(performance.now()-started)/1000;}
      },
      cached:range=>{if(force)return null;const chunk=previous[range.startSeconds+':'+range.durationSeconds];return chunk?.unifiedGoalCalls===true&&chunk?.promptRevision==='phonetic-hiragana-20261112-v1'&&Array.isArray(chunk.utterances)?chunk:null;},
      save:(range,response)=>{alive();saveChunk(source,range,response);},
      isCancelled:()=>signal.aborted||id!==generation,
      onFailure:()=>{if(id===generation)abortController?.abort();},
      onProgress:({index,phase,done,total,reused,inFlight})=>{
       if(id!==generation)return;
       progressUI.segments(done,total,inFlight);
       eta.chunks(done,total);
       renderEta();
       const location=' 区間 '+(index+1)+'/'+total;
       if(phase==='decoding')status('音声をWAVに変換中：'+location+' / 完了 '+done+'/'+total);
       else if(phase==='submitted')status('Geminiへ並列送信中：完了 '+done+'/'+total+' / 処理中 '+inFlight+' 区間');
       else if(phase==='cached')status('保存済みの区間を再利用：完了 '+done+'/'+total+'（再利用 '+reused+'）');
       else if(phase==='received')status('Gemini解析が進行中：完了 '+done+'/'+total+' / 処理中 '+inFlight+' 区間');
      }
     });
     geminiSeconds=(performance.now()-geminiStarted)/1000;
     alive();
     answer=mergeWavSegmentEvents(completed.responses,segmenter.durationSeconds);
     answer.meta.cacheStatus=completed.responses.every(x=>x.promptRevision==='phonetic-hiragana-20261112-v1')?'current-prompt':'mixed-or-legacy';
     if(!waveformFailed)decodedDuringGemini=waveform.finish();
     saveResult(source,answer);
    }finally{
     await segmenter.close();
    }
   }
   const parsed=parseAudioEvents(JSON.stringify(answer),duration);
   alive();
   const waveformStarted=performance.now();
   progressUI.waveform(0);
   eta.finishing();
   renderEta();
   status('Gemini候補'+parsed.events.length+'件。確認用の音声波形を準備しています…');
   // Existing waveform wins, then the one reused from streamed WAV segments.
   // Partial chunk caches may still need the legacy local-only decoder.
   const restored=await restoreGeminiReviewWaveform({
    durationSeconds:duration,
    existing:source.bins?.length?{bins:source.bins,duration:source.duration}:null,
    streamed:decodedDuringGemini,
    stored:cachedWaveform(source),
    decodeAudio:(onProgress,check)=>decodeAudio(source.file,onProgress,check),
    onProgress:(label,progress)=>{if(id===generation){
     status('確認用波形を準備中… '+Math.round(progress)+'%');
     progressUI.waveform(progress);
    }},
    check:alive
   });
   const decoded=restored.decoded;
   if(restored.recovered){
    status('Geminiの音声解析結果は保存済みです。iPhoneが元動画の参照を失ったため、波形なしの確認画面を復元しています。映像を再生できない場合は元動画を端末に保存して選び直してください。');
   }else saveWaveform(source,decoded);
   waveformSeconds=(performance.now()-waveformStarted)/1000;
   alive();
   progressUI.finalizing();
   const summary=await commitResults({source,parsed,audio:{durationSeconds:duration},decoded,answer,fromCache:!!cache,batch});
   globalThis.dispatchEvent?.(new CustomEvent('ps-audit',{detail:{action:'VIDEO_ANALYZED',seconds:duration,count:summary?.candidates}}));
   alive();
   progressUI.complete();
   setCurrentEta('この動画の解析は完了しました');
   status((restored.recovered?
    'Gemini結果を救済しました（'+summary.candidates+'件）。元動画へのアクセスが切れているため波形は表示できません。元のMOV/MP4を「ファイル」に保存して再選択すると、動画を確認できます。既存の解析結果は再利用できます。':
    'Gemini解析完了：'+summary.candidates+'件の候補（'+summary.merged+'件の近接反応を統合）。')+
    (cache?'保存済みのAI結果を利用。':'WAV音声を '+(answer.meta?.segments||'?')+' 区間に分けて並列解析。')+
    ' API方式：'+(answer.meta?.api||'不明')+'。'+
    ' 所要 '+elapsed(started)+'（区間処理 '+geminiSeconds.toFixed(1)+'秒、WAV変換 '+wavSeconds.toFixed(1)+'秒、'+
    'Gemini API待ち延べ '+apiWaitSum.toFixed(1)+'秒、波形 '+waveformSeconds.toFixed(1)+'秒）。'+
    ' 下の「確認してキープ」で再生できます。');

  return true;
 };
 const run=async force=>{
  const source=selectedSource(state);
  if(!source)return auditDecision('AI_SKIPPED');
  if(processing||state.working||state.exporting||state.geminiProcessing)return auditDecision('AI_BUSY');
  const access=force?$('geminiMainAccess').value.trim():verifyAccess([source]);
  if(access===null)return auditDecision('AI_BLOCKED');
  // Force refresh requires network access even if the old answer is cached.
  if(force && (!API_ENDPOINT||!access||!$('geminiMainConsent').checked)){
   auditDecision('AI_BLOCKED');
   status('再解析にはAPIアクセスコードと音声送信の同意が必要です。');
   return;
  }
  if(force)auditDecision('AI_REANALYSIS');
  const id=++generation;
  inBatch=false;
  eta.start([source],{cached:src=>!force&&!!cachedResult(src)});
  eta.begin(source);
  renderEta();
  const previousBatch=$('geminiBatchProgress');
  if(previousBatch)previousBatch.hidden=true;
  abortController=new AbortController();
  setGeminiWorking(true);
  let finished=false,failure='';
   globalThis.dispatchEvent?.(new CustomEvent('ps-audit',{detail:'AI_START'}));
  try{
   finished=Boolean(await analyzeOne({source,access,id,signal:abortController.signal,force}));
  }catch(e){
   failure=e?.message||String(e);
   if(id===generation){
    const unavailable=isUnavailableFileError(e);
    status(unavailable?
     'iPhoneが元動画を読み出せませんでした。iCloud上の動画なら「写真」でダウンロードするか「ファイル」に保存し、PSで選び直してください。解析済み区間は保存されているため、再選択後に再利用できる可能性があります。詳細：'+(e?.message||String(e)):
     'Gemini解析エラー：'+(e?.message||String(e)));
    progressUI.fail('解析が完了しませんでした');
    setCurrentEta('残り時間の推定を終了しました');
   }
  }finally{
   activeBatchStep=null;
   setGeminiWorking(false);
   abortController=null;
   eta.clear();
   globalThis.dispatchEvent?.(new CustomEvent('ps-audit',{detail:finished?'AI_OK':'AI_ERROR'}));
   if(id===generation)onComplete({success:finished,error:failure,failures:finished?0:1});
  }
 };
 const runBatch=async()=>{
  const forceAll=document.querySelector('input[name="geminiBatchMode"]:checked')?.value==='all';
  const videos=candidates(state).slice();
  if(!videos.length)return auditDecision('AI_SKIPPED');
  if(processing||state.working||state.exporting||state.geminiProcessing)return auditDecision('AI_BUSY');
  const pending=videos.filter(src=>!(src.analysisEngine==='gemini'&&src.bins?.length));
  if(!pending.length&&!forceAll){
   auditDecision('AI_CACHE_REUSED');
   status('選んだ動画はすべてGemini解析済みです。');
   // Reusing fully analyzed local videos is still a completed analysis flow.
   // Show the next-action dialog instead of leaving first-time testers stuck.
   onComplete({success:true,failures:0,cached:true});
   return;
  }
  const access=verifyAccess(forceAll?videos:pending);
  if(access===null)return auditDecision('AI_BLOCKED');
  const id=++generation;
  if(forceAll)auditDecision('AI_REANALYSIS');
  const cancelled=()=>id!==generation;
   globalThis.dispatchEvent?.(new CustomEvent('ps-audit',{detail:{action:'BATCH_START',count:videos.length}}));
  inBatch=true;
  eta.start(videos,{
   finished:src=>!forceAll&&src.analysisEngine==='gemini'&&!!src.bins?.length,
   cached:src=>!forceAll&&!!cachedResult(src)
  });
  setGeminiWorking(true);
  refreshBatchProgress({total:videos.length});
  let outcome=null;
  try{
   const result=await runGeminiVideoBatch({
    videos,
    isAlreadyAnalyzed:src=>!forceAll&&src.analysisEngine==='gemini'&&!!src.bins?.length,
    isCancelled:cancelled,
    processVideo:async src=>{
     abortController=new AbortController();
     return analyzeOne({source:src,access,id,signal:abortController.signal,batch:true,force:forceAll});
    },
    onProgress:progress=>{
     activeBatchStep=progress.phase==='starting'?{
      index:progress.index,total:progress.total,name:sourceDisplayName(progress.video)
     }:activeBatchStep;
     if(progress.phase==='starting')eta.begin(progress.video);
     else if(['complete','failed','skipped'].includes(progress.phase))
       eta.end(progress.video,{
        skipped:progress.phase==='skipped',failed:progress.phase==='failed'
       });
     refreshBatchProgress(progress);
     renderEta();
     if(progress.phase==='failed')setCurrentEta('この動画は解析できませんでした');
     if(progress.phase==='skipped')setCurrentEta('解析済みの動画を再利用しました');
     if(progress.phase==='starting')status('解析を開始しています…');
    }
   });
   outcome={success:result.success+result.skipped>0,
    failures:result.failures.length,
    error:result.failures.map(f=>f.name+'：'+f.error).join(' ／ ')};
   activeBatchStep=null;
    window.dispatchEvent(new CustomEvent('ps-audit',{detail:result.cancelled?'BATCH_CANCEL':result.failures.length?'BATCH_ERRORS':'BATCH_COMPLETE'}));
   if(result.cancelled){
    status('一括解析を中止しました。'+result.processed+'/'+result.total+
      '本は処理済みです。成功区間は再利用できます。');
    progressUI.fail('一括解析を中止しました');
   }else{
    status('一括解析が終了しました。解析成功 '+result.success+
     '本／解析済みを再利用 '+result.skipped+'本／失敗 '+result.failures.length+'本。'+
     (result.failures.length
       ?' 失敗：'+result.failures.map(f=>f.name+'（'+f.error+'）').join(' ／ ')
       :' 下の「確認してキープ」でシーンを編集できます。'));
    if(result.success+result.skipped>0 && state.bins){
     $('resultsPanel').scrollIntoView({behavior:'smooth',block:'start'});
    }
   }
  }catch(e){
    window.dispatchEvent(new CustomEvent('ps-audit',{detail:{action:'BATCH_ERRORS',error:e?.name}}));
   outcome={success:false,failures:videos.length,error:e?.message||String(e)};
   status('解析失敗：'+outcome.error);
   progressUI.fail('一括解析が完了しませんでした');
  }finally{
   activeBatchStep=null;
   setGeminiWorking(false);
   abortController=null;
   inBatch=false;
   eta.clear();
   if(outcome)onComplete(outcome);
  }
 };
 $('geminiResetAllCache')?.addEventListener('click',()=>{
 if(processing||state.geminiProcessing)return;
 if(!window.confirm('全動画の解析キャッシュ・ハイライト候補・ローカルのゴール情報を削除します。SS登録済みデータと元動画は残ります。元に戻せません。'))return;
 if(!window.confirm('最終確認：この端末の解析・ゴール情報をすべて初期化しますか？'))return;
 const prefixes=[CACHE_KEY,SEGMENT_CACHE_KEY+'::',WAVEFORM_CACHE_KEY+'::','peakstamp_confirmed_goals_v1:','peakstamp_callout_pilot_v1:','peakstamp_callout_pilot_v2:','peakstamp_current_video_project_v1'];
 let count=0;
 try{
  for(let i=localStorage.length-1;i>=0;i--){const key=localStorage.key(i);if(key&&prefixes.some(p=>key===p||key.startsWith(p))){localStorage.removeItem(key);count++;}}
  for(const src of candidates(state)){src.analysisEngine=null;src.bins=null;src.candidates=[];}
  status('保存データ '+count+'件を削除しました。動画を再読み込みして最初から解析してください。');
  refreshGeminiPrimary(state);
 }catch(e){status('削除失敗：'+(e?.message||String(e)));}
});
$('geminiMainRun').addEventListener('click',()=>run(false));
 $('geminiMainBatch')?.addEventListener('click',runBatch);
 $('geminiMainForce').addEventListener('click',()=>run(true));
 refreshGeminiPrimary(state);
}
