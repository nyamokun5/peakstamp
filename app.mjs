import {initResume} from './resume.mjs';
import {primaryHighlight,sceneInReviewTab,highlightKindLabel} from './highlight-priority.mjs?v=labels1';
import {saveHighlightHistory,restoreHighlightHistory,hydrateHighlightHistory,hasHighlightResults} from './highlight-history.mjs?v=one-tap1';
import {initYouTubeMirror} from './youtube-mirror-ui.mjs?v=short1';
import { confirmedCard, showMatchReview } from './match-review.mjs';
import {videoMatchup,saveVideoMatchup} from './video-matchup.mjs?v=5';
import {initAnalysisNames} from './sposched-analysis-names.mjs?v=official-guest1';
import { detectHighlights, formatTime, makeComment } from './detector.mjs?v=peak52';
import { initWhisperExperiment, refreshWhisperTargets } from './whisper-experiment.mjs?v=whisper21';
import { initAIReview, refreshAIReview } from './ai-review.mjs?v=shot-probe9';
import { initVideoExplore, refreshVideoExplore } from './video-explore.mjs?v=5';
import { initCloudAudioPilot, refreshCloudAudioPilot } from './cloud-audio-pilot.mjs?v=5';
import { initGeminiPrimary, refreshGeminiPrimary } from './gemini-primary.mjs?v=youtube-unified1';
import { initGeminiCalloutPilot } from './gemini-callout-pilot.mjs?v=callout38';
import { initGoalStatsReview } from './goal-stats-ui.mjs?v=youtube-unified1';
import { keepGoalClip, rejectGoalClip, syncGoalClipDecisions } from './goal-video-clip.mjs?v=one-tap1';
import {createGoalDrafts} from './goal-stats.mjs?v=source-matchup5';
import {saveCurrentGoalProject} from './goal-project.mjs?v=project1';
import { geminiEventsToCandidates } from './gemini-candidates.mjs?v=focus1';
import { createAudioBinCollector } from './audio-features.mjs?v=audio12';
import { initMontageEditor, updateMontageEditor } from './montage-ui.mjs?v=one-tap1';
import { buildMultiClipPlan, sourceTimestampComments } from './multi-plan.mjs?v=one-tap1';
import { createEditTransfer } from './edit-transfer.mjs';
import { getCandidateEnd, clipMarkerPositions, formatTimelineTime, timelineTimeAt, clampTimelineEdge, normalizeSceneZoom, normalizeSceneFocus } from './editing-rules.mjs?v=peak52';
import { attachScenePinchEditor } from './scene-gesture.mjs?v=compact49';
import { lineShareUrl, normalizeVisibleLineUrl } from './line-share.mjs?v=line17';
import { DEFAULT_PLAY_LABEL, PLAY_LABELS, nextUndecided, judgeScene, restoreJudgment, replayBounds, reviewUndoClearance } from './review-flow.mjs?v=focus1';
import { createSceneReplayMedia } from './scene-replay-media.mjs?v=firsttap1';
import { createScenePreviewAudio } from './scene-preview-audio.mjs?v=1';
import { toggleScenePreviewPlayback, seekScenePreview } from './scene-preview-playback.mjs?v=autoplay51';
import { initFirstRunGuide } from './first-run-guide.mjs?v=minimalmobile1';
import {initSettingsNavigation} from './settings-navigation.mjs?v=settingskeep1';
import {initWorkflowSteps} from './workflow-steps.mjs?v=workflowui1';
import {initJourneyCoach,analysisCounts} from './journey-coach.mjs?v=minimalmobile1';
import {assignMatchNumber,setMatchNumber,sourcePartLabel,joinPreviousMatch,sourceDisplayName,sortFilesByFilename,sortSourcesByFilename,resetMatchNumbersToFilenameOrder} from './match-label.mjs?v=multi-part1';

const $ = id => document.getElementById(id);
const youtubeMode=new URLSearchParams(location.search).has('youtube');
let youtubeOrganizer=null;
let youtubeMirror=null;
// Keep one video decoder across scene cards, independent of Gemini/candidate data.
const sceneReplayMedia=createSceneReplayMedia(()=>document.createElement('video'));
// Session preview volume persists while moving between scene cards.
const scenePreviewAudio=createScenePreviewAudio();
// When someone copies the address bar, preserve LINE's external-browser flag.
// This does NOT switch browser after LINE has already opened an in-app page.
try {
  const normalized=normalizeVisibleLineUrl(window.location.href);
  if(normalized && window.history?.replaceState)
    window.history.replaceState(window.history.state,'',normalized);
} catch {
  // The app remains usable even if a browser blocks History API operations.
}

const make = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const state = {
  file: null, objectUrl: null, duration: 0, bins: null, candidates: [], sources: [],
  sensitivity: 'normal', leadSeconds: 4, maxResults: 8,
  working: false, cancelled: false, exporting: false, geminiProcessing: false
};
// Keep ALL optional functions mounted and their listeners intact. Only move
// panels into disclosure containers before the modules initialize.
const geminiExtras=$('geminiAdvancedTools');
for(const node of [
  document.querySelector('#geminiPrimaryPanel .gemini-diagnostics'),
  $('geminiMainForce'),
  document.querySelector('#geminiPrimaryPanel .gemini-diagnostic-export'),
  ...document.querySelectorAll('#geminiPrimaryPanel .gemini-diagnostics'),
  document.querySelector('.legacy-audio-details')
]){
 if(node && !geminiExtras.contains(node))geminiExtras.append(node);
}
const advancedTools=$('advancedTools');
for(const node of [$('geminiCalloutPanel'),document.querySelector('.extra-analysis-tools')]){
 if(node)advancedTools.append(node);
}
let resume;
const workflow=initWorkflowSteps({
 hasMedia:()=>state.sources.length>0,
 hasReview:()=>state.sources.some(src=>Boolean(
  src.bins?.length||src.candidates?.length||
  createGoalDrafts(src,window.localStorage).items.length
 )),
 hasExport:()=>state.sources.some(src=>src.candidates?.some(item=>item.enabled===true)),
 onChange:stage=>{
  resume?.stage(stage);
  // Moving among steps must not delete any File/Blob URLs, edit ranges or AI
  // metadata. Pause only conflicting decoders.
  closeInlinePreview();
  sceneReplayMedia.dispose();
 }
});
function reviewMatches(done) {
  showMatchReview(state.sources, window.localStorage, () => { syncSources(); done(); }, state.ssNameContext?.snapshot, ssNames.setPlacementTeams);
}
function analysisCompleted(result) {
  if (!result.success || !state.sources.length) return coaching.analysisFinished(result);
  reviewMatches(()=>coaching.analysisFinished(result));
}
function openPendingHighlights() {
  workflow.setStage('edit',{scroll:false});
  reviewTab='all';drawResults();
  const first=$('highlightList').querySelector('.play-btn');
  if (first) {
    first.click();
    first.closest('.highlight-entry')?.scrollIntoView({block:'start'});
  } else if(state.sources.some(src=>src.candidates?.some(c=>c.enabled))) {
    workflow.setStage('export');
  } else {
    coaching.highlightReviewFinished({kept:0});
  }
}
function showMatchupReview(){
 workflow.setStage('analysis',{scroll:false});
 const list=$('sourceList');
 let next=document.getElementById('matchupReviewNext');
 if(!next){
  next=document.createElement('button');next.id='matchupReviewNext';
  next.type='button';next.textContent='ゴールを確認';
  next.addEventListener('click',()=>{
   // Source edits are saved and goal drafts are rebuilt before navigation.
   syncSources();
   document.getElementById('matchupReviewNext').hidden=true;
   workflow.setStage('edit',{scroll:false});
   $('goalStatsPanel').scrollIntoView({behavior:'smooth',block:'start'});
   coaching.showGoalIntro();
  });
  list.before(next);
  next.className='workflow-next-btn';
  next.style.cssText='display:block;width:100%;min-height:52px;margin:12px 0;font-size:17px;font-weight:700';
 }
 next.hidden=false;
 list.scrollIntoView({behavior:'smooth',block:'start'});
 const blank=state.sources.filter(s=>{const m=videoMatchup(s,window.localStorage);return !m.teamA||!m.teamB;}).length;
 next.textContent=blank?'ゴールを確認（未入力 '+blank+'試合）':'ゴールを確認';
}
const coaching=initJourneyCoach({
 counts:()=>analysisCounts(state.sources,state.sources.flatMap(src=>
  createGoalDrafts(src,window.localStorage).items.map(item=>({item})))),
 actions:{
  reviewMatchups:()=>showMatchupReview(),
  registerGoals:()=>{
   workflow.setStage('edit',{scroll:false});
   $('ssInlinePreview')?.closest('section')?.scrollIntoView({behavior:'smooth',block:'start'});
   $('ssInlinePreview')?.click();
  },
  goAnalysis:()=>{workflow.setStage('analysis',{scroll:false});$('geminiPrimaryPanel').scrollIntoView({behavior:'smooth',block:'start'});},
  goGoals:()=>{workflow.setStage('edit',{scroll:false});$('goalStatsPanel').scrollIntoView({behavior:'smooth',block:'start'});},
  showGoalList:()=>{goalReview.reviewAll();},
  goHighlights:()=>{
   workflow.setStage('edit',{scroll:false});
   reviewTab='all';drawResults();
   const target=$('resultsPanel');
   if(!target.hidden)target.scrollIntoView({behavior:'smooth',block:'start'});
  },
  reviewAllHighlights:()=>{
   workflow.setStage('edit',{scroll:false});
   reviewTab='reviewed';drawResults();
   $('highlightList').querySelector('.play-btn')?.click();
   $('resultsPanel').scrollIntoView({behavior:'smooth',block:'start'});
  },
  goExport:()=>workflow.setStage('export'),
  showExportPreview:()=>{$('montagePreview').scrollIntoView({behavior:'smooth',block:'start'});},
  saveHSJson:()=>{void saveHSJson();}
 }
});
const guide=initFirstRunGuide({hasPriorAnalysis:()=>{
  try {return Object.keys(JSON.parse(localStorage.getItem('peakstamp_gemini_primary_json_v1')||'{}')).length>0;}
  catch{return false;}
}});
const STEP = .25;
let activeInlineClose = null;
let reviewTab = 'all';
let autoOpeningNextReplay = false;
let lastRejected = null;
let undoTimer = null;
const UNDO_VISIBLE_MS = 5000;
function currentClipOptions(){return {mode:'peak'};}
function closeInlinePreview() { if (activeInlineClose) { const fn = activeInlineClose; activeInlineClose = null; fn(); } }
function error(id, message) {
  $(id).textContent = message;
  $(id).hidden = !message;
}
function progress(message, value) {
  $('progressArea').hidden = false;
  $('progressLabel').textContent = message;
  const percentage = Math.max(0, Math.min(100, Math.round(value || 0)));
  $('progressPercent').textContent = percentage + '%';
  $('progressBar').style.width = percentage + '%';
}
let nextSourceId = 0;
let sourceOrderWasManuallyChanged=false;
let appendOnPick = false;
// Imported files define today's working project; retain only their file IDs.
// Individual audio, video and goal cache entries stay unchanged.
const rememberGoalProject=(newProject=false)=>{
 try{saveCurrentGoalProject(window.localStorage,state.sources,{newProject});}
 catch(e){console.warn('PeakStamp project membership could not be saved:',e?.message);}
};
let filePickerOpenedAt = null;
let importTimingSequence = 0;
function elapsedLabel(milliseconds) {
  return milliseconds < 1000 ? Math.round(milliseconds) + 'ms'
    : (milliseconds / 1000).toFixed(1) + '秒';
}
$('fileInput').addEventListener('click', () => {
  // The native picker may browse Photos, retrieve iCloud originals and convert
  // media before firing "change"; this timer ALSO includes human selection time.
  filePickerOpenedAt = performance.now();
  error('loadError', '');
});
function showIncompleteFilePick() {
  // Native iOS Photos/Files picker sometimes returns without selected File objects.
  // We cannot access, speed up, or measure the OS-side preparation itself.
  const waited = filePickerOpenedAt === null ? '' :
    '（選択画面を開いてから約' + elapsedLabel(performance.now() - filePickerOpenedAt) + '）';
  filePickerOpenedAt = null;
  error('loadError','動画の選択が完了しませんでした' + waited +
    '。大きな動画はSafariで1本ずつ選択するか、写真アプリから「未編集のオリジナルを書き出す」で「このiPhone内」に保存し、ファイルから選択してください。');
}
$('fileInput').addEventListener('cancel', showIncompleteFilePick);
function busy(value) {
  state.working = value;
  $('fileInput').disabled = value || state.exporting || state.geminiProcessing;
  $('changeFile').disabled = value || state.exporting || state.geminiProcessing;
  $('addFiles').disabled = value || state.exporting || state.geminiProcessing;
  $('analyzeButton').disabled = value || state.geminiProcessing || !state.sources.length;
  $('analyzeButton').textContent = value ? '音声を解析中…' : '⌁　音声を解析する　→';
  $('cancelButton').hidden = !value;
  refreshAIReview(state);
  refreshVideoExplore(state);
  refreshCloudAudioPilot(state);
  refreshGeminiPrimary(state);
}
function syncSources({skipGoalReviewRefresh=false}={}) {
  resume?.sync();
  closeInlinePreview();
  // Existing single-video controls still point to the first file.
  const first = state.sources[0] || null;
  state.file = first?.file || null;
  state.objectUrl = first?.objectUrl || null;
  let offset = 0;
  const bins = [];
  const candidates = [];
  for (const source of state.sources) {
    source.offset = offset;
    // The goal editor owns video decisions, stored independently of its
    // scorer/assist confirmation. Restore them after every reanalysis.
    saveHighlightHistory(source,window.localStorage);
    syncGoalClipDecisions(source,createGoalDrafts(source,window.localStorage).items);
    if(source.bins)bins.push(...source.bins);
    // Accepted goal videos are eligible for export even before the normal
    // audio-waveform scan and must count with other kept clips.
    candidates.push(...(source.candidates||[]).filter(item=>
      hasHighlightResults(source)||Boolean(item.goalRecordId)));
    offset += Number(source.duration)||0;
  }
  state.duration = offset;
  state.bins = bins.length ? bins : null;
  state.candidates = candidates;
  refreshWhisperTargets(state);
  refreshAIReview(state);
  refreshVideoExplore(state);
  refreshGeminiPrimary(state);
  refreshCloudAudioPilot(state);
  // Goal Keep/Reject already owns the next-scene transition. Do not
  // synchronously rebuild its editor while its tap handler is advancing.
  if(!skipGoalReviewRefresh)goalReview?.refresh();
  calloutPilot?.refresh();
  if (lastRejected && !state.candidates.includes(lastRejected.item)) clearUndoReview();
  // Goal scene review has its own priority section above Step 03.
  // Do not show an empty regular results panel for goal-only projects.
  const hasResults=state.sources.some(hasHighlightResults);
  $('resultsPanel').hidden = !hasResults;
  $('standardReviewArea').hidden = !hasResults;
  $('multiWaveNotice').hidden = state.sources.length <= 1;
  $('commentHelp').hidden = state.sources.length <= 1;
  $('commentHeading').textContent = '動画ごとのYouTubeタイムスタンプ';
  if (hasResults) drawResults();
  else updateMontageEditor(state);
  renderSourceList();
  workflow.autoAdvance({busy:state.geminiProcessing||state.working||state.exporting||Boolean(document.getElementById('matchupReviewNext')&&!document.getElementById('matchupReviewNext').hidden)});
  guide.update({hasVideo:state.sources.length>0,hasResults});
  youtubeOrganizer?.save();youtubeOrganizer?.refresh();youtubeMirror?.refresh();
}
function renderSourceList() {
  const sources = state.sources;
  document.body.classList.toggle('has-media',sources.length>0);
  $('fileDetails').hidden = sources.length === 0;
  $('sourceBoard').hidden = sources.length === 0;
  $('uploadZone').hidden = sources.length > 0;
  $('sourceCount').textContent = String(sources.length);
  $('fileName').textContent = sources.length + '本の動画を選択中';
  const megabytes = sources.reduce((n,s) => n + s.file.size,0)/1048576;
  $('fileSize').textContent = megabytes.toFixed(1) + ' MB 合計';
  $('analyzeButton').disabled = !sources.length || state.working || state.exporting || state.geminiProcessing;
  const preview = $('preview');
  const selected = sources.find(source => source.id === preview.dataset.sourceId && source.objectUrl === preview.src);
  if (!selected) {
    preview.pause();
    if (preview.hasAttribute('src')) {
      preview.removeAttribute('src');
      preview.load();
    }
    delete preview.dataset.sourceId;
    preview.preload = 'none';
    preview.hidden = true;
  }
  $('videoWrapper').hidden = !selected;
  if (!sources.length) {
    $('fileImportTiming').hidden = true;
    $('fileImportHelp').hidden = true;
  }
  updateAcceptHighlight();
  const list = $('sourceList');
  list.replaceChildren(...sources.map((source, i) => {
    const card = make('div','source-item');
    const num = make('span','source-order',String(i + 1));
    const info = make('div','source-info');
    const filename=make('strong','source-match-title',sourcePartLabel(source,sources));
    const status=source.error?'解析失敗：'+source.error:source.bins?'解析済み · '+formatTime(source.duration)+' · '+source.candidates.length+'件':source.highlightHistoryLoaded?'履歴を復元 · キープ '+source.candidates.filter(c=>c.enabled===true).length+'件':'未解析（動画時間未確認）';
    const label=make('label','source-match-editor','試合番号');
    const input=make('input','source-match-number');
    input.type='number';input.inputMode='numeric';input.min='1';input.max='999';
    input.step='1';input.value=String(source.matchNumber||i+1);
    input.setAttribute('aria-label','動画の試合番号');
    input.addEventListener('change',()=>{
      if(!setMatchNumber(source,input.value,window.localStorage)){
        input.value=String(source.matchNumber||i+1);
        error('loadError','試合番号は1〜999で入力してください。');return;
      }
      error('loadError','');
      syncSources();
    });
    label.append(input);
    const matchup=videoMatchup(source,window.localStorage);
    const matchupLabel=make('label','source-match-editor','対戦チーム');
    const matchupInput=make('input','source-match-number');
    matchupInput.type='text';matchupInput.maxLength=120;
    matchupInput.placeholder='例：1 vs 2';
    matchupInput.value=matchup.teamA&&matchup.teamB?matchup.teamA+' vs '+matchup.teamB:'';
    matchupInput.setAttribute('aria-label','対戦チーム');
    // Save as soon as a complete pair is typed, before the user taps Next.
    // iPhone Safari may not fire change/blur before navigation.
    matchupInput.addEventListener('input',()=>{
      const parts=matchupInput.value.split(/\\s*(?:vs?\\.?|対)\\s*/i);
      if(parts.length===2&&parts[0].trim()&&parts[1].trim())
       saveVideoMatchup(source,window.localStorage,parts[0],parts[1]);
    });
    matchupInput.addEventListener('change',()=>{
      const parts=matchupInput.value.split(/\s*(?:vs?\.?|対)\s*/i);
      if(parts.length!==2||!parts[0].trim()||!parts[1].trim()){
        error('loadError','対戦チームは「1 vs 2」の形式で入力してください。');return;
      }
      if(!saveVideoMatchup(source,window.localStorage,parts[0],parts[1])){
        error('loadError','対戦チームを保存できませんでした。');return;
      }
      error('loadError','');syncSources();
      const next=document.getElementById('matchupReviewNext');
      if(next&&!next.hidden){const blank=state.sources.filter(s=>{const m=videoMatchup(s,window.localStorage);return !m.teamA||!m.teamB;}).length;next.textContent=blank?'ゴールを確認（未入力 '+blank+'試合）':'ゴールを確認';}
    });
    matchupLabel.append(matchupInput);
    // At import the organizer needs to match the clip to its match. Show the
    // ORIGINAL filename directly, rather than hiding it behind a disclosure.
    const original=make('small','source-original-filename',source.file.name);
    original.title=source.file.name;
    info.append(filename,original,make('small','source-state',status));
    card.append(num,info,label,matchupLabel);
    const controls = make('div','source-controls');
    const move = (label,diff) => {
      const button = make('button','source-control',label);
      button.type = 'button';
      button.disabled = state.working || state.exporting || state.geminiProcessing || i + diff < 0 || i + diff >= sources.length;
      button.addEventListener('click', () => {
        const other = i + diff;
        [sources[i],sources[other]]=[sources[other],sources[i]];
        sourceOrderWasManuallyChanged=true;
        rememberGoalProject();
        syncSources();
      });
      controls.append(button);
    };
    move('↑',-1); move('↓',1);
    if(source.error&&!source.youtubeId){
      const retry=make('button','source-control','この動画を選び直す');
      retry.type='button';retry.disabled=state.working||state.exporting||state.geminiProcessing;
      retry.addEventListener('click',()=>{
        const picker=document.createElement('input');picker.type='file';picker.accept='video/*,.mov,.mp4';
        picker.addEventListener('change',()=>{
          const file=picker.files?.[0];if(!file)return;
          if(file.name!==source.file.name||file.size!==source.file.size||file.lastModified!==source.file.lastModified){
            error('loadError','編集を保護するため、同じ元動画を選択してください。別ファイルは「動画を追加」から読み込めます。');return;
          }
          scenePreviewAudio.dispose();sceneReplayMedia.dispose();
          URL.revokeObjectURL(source.objectUrl);if(source.mediaObjectUrl)URL.revokeObjectURL(source.mediaObjectUrl);source.file=file;source.objectUrl=URL.createObjectURL(file);source.error='';
          error('loadError','動画を再選択しました。「全動画をまとめて解析」で未解析分を再開できます。');syncSources();
        });picker.click();
      });controls.append(retry);
    }

    if(i>0){
      const continuation=make('button','source-control','前の動画と同じ試合');
      continuation.type='button';
      continuation.disabled=state.working||state.exporting||state.geminiProcessing;
      continuation.addEventListener('click',()=>{
        if(state.working||state.exporting||state.geminiProcessing)return;
        if(joinPreviousMatch(sources,i,window.localStorage)){
          rememberGoalProject();syncSources();
        }
      });
      controls.append(continuation);
    }
    const del = make('button','source-control source-remove','×');
    del.type = 'button';
    del.disabled = state.working || state.exporting || state.geminiProcessing;
    del.setAttribute('aria-label',source.file.name+' を削除');
    del.addEventListener('click', () => {
      closeInlinePreview();
      // Release the retained decoder before revoking a media Blob URL.
      scenePreviewAudio.dispose();
      sceneReplayMedia.dispose();
      sources.splice(i,1);
      URL.revokeObjectURL(source.objectUrl);if(source.mediaObjectUrl)URL.revokeObjectURL(source.mediaObjectUrl);
      rememberGoalProject();
      syncSources();
    });
    controls.append(del);
    card.append(controls);
    if (source.objectUrl) {
      const timestamp = make('button','source-timestamp preview-load-button','タイムスタンプをつける');
      timestamp.type = 'button';
      timestamp.setAttribute('aria-controls','videoWrapper');
      timestamp.addEventListener('click', () => openTimestampPreview(source));
      card.append(timestamp);
    }
    return card;
  }));
}
function chooseFiles(files, append = false, restoring = false) {
  if (state.working || state.exporting || state.geminiProcessing || !files?.length) return;
  const incoming = restoring ? files : sortFilesByFilename(Array.from(files).filter(file =>
    /\.(mp4|mov|m4v)$/i.test(file.name)||/^video\//.test(file.type)));
  if (!incoming.length) {
    error('loadError','動画ファイル（MOV / MP4）を選んでください。');
    return;
  }
  closeInlinePreview();
  if (!append) {
    scenePreviewAudio.dispose();
    sceneReplayMedia.dispose();
    state.sources.forEach(source => URL.revokeObjectURL(source.objectUrl));
    state.sources = [];
    sourceOrderWasManuallyChanged=restoring;
  }
  const seen = new Set(state.sources.map(s =>
    s.file.name + ':' + s.file.size + ':' + s.file.lastModified));
  let added = 0;
  for (const file of incoming) {
    const key = file.name + ':' + file.size + ':' + file.lastModified;
    if (seen.has(key)) continue;
    if (state.sources.length >= 12) break; // Keep memory manageable on iPhone.
    const source={id:'video-'+(++nextSourceId),file,
      objectUrl:URL.createObjectURL(file),duration:0,
      bins:null,candidates:[],error:''};
    hydrateHighlightHistory(source,window.localStorage);
    state.sources.push(source);
    seen.add(key);
    added++;
  }
  // The browser's multi-file selection order isn't reliably lexical on iOS.
  // Sort the whole set by numeric filename until the organizer manually moves
  // clips. Append subsequent files without scrambling a manual ordering.
  if(!sourceOrderWasManuallyChanged)sortSourcesByFilename(state.sources);
  state.sources.forEach((src,index)=>assignMatchNumber(src,index,window.localStorage));
  rememberGoalProject(!append);
  error('loadError',state.sources.length === 12 && incoming.length > added
    ? '一度に選べる動画は最大12本です。' : '');
  $('progressArea').hidden = true;
  error('analysisError','');
  syncSources();
}
// Temporary TEST-only cache. Never automatically overwrite the saved set.
if($('testVideoCachePanel'))$('testVideoCachePanel').hidden=document.body.dataset.ssAnalysis!=='staging';
for(const [id,action] of [
 ['testVideoSave',async cache=>{
  if(state.working||state.exporting||state.geminiProcessing)throw Error('処理完了後に保存してください');
  const n=await cache.saveTestVideos(state.sources.map(src=>src.file));
  return n+'本の動画をこの端末に保存しました';
 }],
 ['testVideoRestore',async cache=>{
  if(state.working||state.exporting||state.geminiProcessing)throw Error('処理完了後に復元してください');
  const files=await cache.restoreTestVideos();
  if(!files.length)throw Error('保存済みの動画がありません');
  chooseFiles(files,false);
  return files.length+'本の動画を復元しました';
 }],
 ['testVideoClear',async cache=>{
  await cache.clearTestVideos();
  return '保存したテスト動画を削除しました（現在の動画はそのままです）';
 }]
]){
 $(id)?.addEventListener('click',async()=>{
  const button=$(id),status=$('testVideoCacheStatus');
  button.disabled=true;status.textContent='端末内の動画を処理中…';
  try{
   const cache=await import('./test-video-cache.mjs');
   status.textContent=await action(cache);
  }catch(e){status.textContent=e.message||String(e);}
  finally{button.disabled=false;}
 });
}
$('sortFilesByName')?.addEventListener('click',()=>{
  if(state.working||state.exporting||state.geminiProcessing)return;
  // Intentional reset: clears only manually assigned match display numbers,
  // not edits, clips, File identities or any Gemini cache.
  resetMatchNumbersToFilenameOrder(state.sources,window.localStorage);
  sourceOrderWasManuallyChanged=false;
  rememberGoalProject();
  syncSources();
});
$('fileInput').addEventListener('change', e => {
  const receivedAt = performance.now();
  const pickerMs = filePickerOpenedAt === null ? null : receivedAt - filePickerOpenedAt;
  const filesProvided = Boolean(e.target.files?.length);
  if (!filesProvided) showIncompleteFilePick();
  else filePickerOpenedAt = null;
  const validFileSelected = Array.from(e.target.files || []).some(file =>
    /\.(mp4|mov|m4v)$/i.test(file.name) || /^video\//.test(file.type));
  chooseFiles(e.target.files,appendOnPick);
  const timingSequence = ++importTimingSequence;
  if (validFileSelected && state.sources.length) {
    // Measure until the browser gets a chance to paint the list, not video decode.
    requestAnimationFrame(() => {
      if (timingSequence !== importTimingSequence) return;
      const appMs = performance.now() - receivedAt;
      const pickerText = pickerMs === null ? '不明' : elapsedLabel(pickerMs);
      $('fileImportTiming').textContent =
        'ファイル選択：' + pickerText + ' ／ PeakStampの一覧表示：' + elapsedLabel(appMs);
      $('fileImportTiming').hidden = false;
      $('fileImportHelp').hidden = false;
    });
  }
  e.target.value = '';
  appendOnPick = false;
});
function openTimestampPreview(source) {
  const heading = $('timestampVideoName');
  heading.textContent = source.file.name;
  $('videoWrapper').hidden = false;
  if (preview.dataset.sourceId !== source.id || preview.error) {
    preview.pause();
    preview.dataset.sourceId = source.id;
    preview.preload = 'metadata';
    preview.src = source.objectUrl;
    preview.hidden = false;
    $('acceptHighlightStatus').textContent = '';
    preview.load();
    updateAcceptHighlight();
  }
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start'});
}
const acceptHighlight = $('acceptHighlight');
const preview = $('preview');
let acceptFeedbackTimer;
function canAcceptHighlight() {
  return !preview.hidden && !preview.error && preview.currentSrc === preview.src && preview.readyState >= HTMLMediaElement.HAVE_METADATA &&
    Number.isFinite(preview.duration) && preview.duration > 0 && Number.isFinite(preview.currentTime);
}
function updateAcceptHighlight() {
  acceptHighlight.hidden = preview.hidden;
  acceptHighlight.disabled = !canAcceptHighlight();
  if (preview.hidden) $('acceptHighlightStatus').textContent = '';
}
for (const event of ['loadedmetadata','durationchange','emptied','error']) {
  preview.addEventListener(event, updateAcceptHighlight);
}
acceptHighlight.addEventListener('click', () => {
  const source = state.sources.find(item => item.id === preview.dataset.sourceId);
  if (!canAcceptHighlight() || !source || preview.currentSrc !== source.objectUrl) return;
  source.duration = preview.duration;
  const peakSeconds = Math.max(0, Math.min(source.duration, preview.currentTime));
  source.candidates.push({
    id: 'manual-' + crypto.randomUUID(),
    sourceId: source.id,
    origin: 'manual',
    peakSeconds,
    time: Math.max(0, peakSeconds - 10),
    manualEnd: Math.min(source.duration, peakSeconds + 5),
    title: '手動採用',
    enabled: true,
    rejected: false
  });
  reviewTab = 'kept';
  syncSources();
  const feedback = $('acceptHighlightStatus');
  feedback.textContent = '採用しました';
  clearTimeout(acceptFeedbackTimer);
  acceptFeedbackTimer = setTimeout(() => { feedback.textContent = ''; }, 1800);
});
$('changeFile').addEventListener('click', () => { appendOnPick = false; $('fileInput').click(); });
$('addFiles').addEventListener('click', () => { appendOnPick = true; $('fileInput').click(); });

async function decodeStreaming(file, update, check) {
  const { Input, BlobSource, ALL_FORMATS, AudioSampleSink } = await import(
    'https://cdn.jsdelivr.net/npm/mediabunny@1.61.3/dist/bundles/mediabunny.min.mjs'
  );
  check();
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file, { maxCacheSize: 4 * 1024 * 1024 })
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw Error('動画に音声トラックがありません');
    if (!await track.canDecode()) throw Error('この音声形式はブラウザでデコードできません');
    const duration = await input.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0) throw Error('動画の長さを取得できません');
    check();
    const collector=createAudioBinCollector(STEP);
    const sink = new AudioSampleSink(track);
    let lastDraw = 0;
    for await (const sample of sink.samples()) {
      try {
        check();
        const channels = sample.numberOfChannels;
        const rate = sample.sampleRate;
        const floats = new Float32Array(sample.allocationSize({ planeIndex: 0, format: 'f32' }) / 4);
        sample.copyTo(floats, { planeIndex: 0, format: 'f32' });
        for (let f = 0; f < sample.numberOfFrames; f += 4) {
          const seconds = sample.timestamp + f / rate;
          if (seconds < 0 || seconds >= duration + 1) continue;
          let p = 0;
          for (let ch = 0; ch < channels; ch++) {
            const v = floats[f * channels + ch] || 0;
            p += v * v;
          }
          collector.push(seconds,p/channels,floats[f*channels]||0,rate,4);
        }
        if (performance.now() - lastDraw > 180) {
          update('音声のピークを解析中', Math.min(99, 100 * (sample.timestamp + sample.duration) / duration));
          lastDraw = performance.now();
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      } finally { sample.close(); }
    }
    check();
    return {
      duration,
      bins: collector.finish(duration)
    };
  } finally { input.dispose(); }
}

async function decodeSmallAudio(file, update, check) {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) throw Error('Web Audio APIが利用できません');
  const ctx = new Context();
  try {
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    const energy = [], count = [];
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const samples = buffer.getChannelData(ch);
      for (let i = 0; i < samples.length; i += 2) {
        if (i % 65536 === 0) check();
        const bin = Math.floor(i / buffer.sampleRate / STEP);
        energy[bin] = (energy[bin] || 0) + samples[i] ** 2;
        count[bin] = (count[bin] || 0) + 1;
      }
      update('音声を解析中', (ch + 1) / buffer.numberOfChannels * 96);
    }
    return {
      duration: buffer.duration,
      bins: Array.from({ length: Math.ceil(buffer.duration / STEP) }, (_, i) => ({
        time: i * STEP, rms: Math.sqrt((energy[i] || 0) / Math.max(1, count[i] || 0))
      }))
    };
  } finally { await ctx.close(); }
}

async function commitGeminiResults({source,parsed,audio,decoded,batch=false}) {
  if(!state.sources.includes(source))throw Error('この動画は既に削除されました。');
  const duration=Number(audio.durationSeconds)||Number(decoded.duration);
  if(!(duration>0)||!Array.isArray(decoded.bins)||!decoded.bins.length)
    throw Error('確認用の音声波形を準備できませんでした。');
  const previous=source.candidates||[];
  const conversion=geminiEventsToCandidates(parsed.events,source.id,duration,previous);
  // Honor already reviewed offline scenes, while avoiding near-duplicate footage.
  const preserved=previous.filter(item=>
    item.origin!=='manual' && (item.enabled===true||item.rejected===true) &&
    !conversion.items.some(candidate=>Math.abs(candidate.peakSeconds-item.peakSeconds)<=4));
  source.duration=duration;
  source.bins=decoded.bins;
  source.candidates=restoreHighlightHistory(source,[...conversion.items,...preserved],window.localStorage);
  source.analysisEngine='gemini';
  source.error='';
  await ssNames.refresh();
  syncSources();
  $('resultsPanel').hidden=false;
  if(!batch)$('resultsPanel').scrollIntoView({behavior:'smooth',block:'start'});
  return {candidates:conversion.items.length,merged:conversion.mergedCount};
}

$('cancelButton').addEventListener('click', () => { state.cancelled = true; });
$('analyzeButton').addEventListener('click', async () => {
  if (!state.sources.length || state.working || state.exporting) return;
  state.cancelled = false;
  busy(true);
  error('analysisError', '');
  const abort = () => { if (state.cancelled) throw Error('解析を中止しました'); };
  const failures = [];
  try {
    const files = [...state.sources];
    for (let i = 0; i < files.length; i++) {
      abort();
      const source = files[i];
      // Keep already edited results when adding more videos; re-run only unprocessed.
      if (source.bins) continue;
      const segmentProgress = (label, percent) => progress(
        sourceDisplayName(source,i)+' ('+(i+1)+'/'+files.length+') · '+label,
        (i + Math.min(100, percent) / 100) / files.length * 100);
      try {
        segmentProgress('解析準備中',0);
        const result = await decodeStreaming(source.file, segmentProgress, abort);
        abort();
        source.duration = result.duration;
        source.bins = result.bins;
        const detected = detectHighlights(source.bins, {
          sensitivity: state.sensitivity, leadSeconds: state.leadSeconds,
          maxResults: state.maxResults, binSeconds: STEP,
        }).map(item => ({ ...item, sourceId: source.id }));
        source.candidates=restoreHighlightHistory(source,detected,window.localStorage);
        source.error = '';
        syncSources();
      } catch (e) {
        if (state.cancelled) throw e;
        source.error = e?.message || String(e);
        failures.push(source.file.name + '：' + source.error);
        renderSourceList();
      }
    }
    syncSources();
    if (!state.bins) throw Error('すべての動画で解析に失敗しました。');
    if (failures.length) {
      error('analysisError', '一部の動画は解析できませんでした：' + failures.join(' / '));
    }
    $('resultsPanel').hidden = false;
  } catch (e) {
    const message = e?.message || String(e);
    error('analysisError', message);
  } finally {
    busy(false);
    $('progressArea').hidden = true;
    renderSourceList();
    if(!state.cancelled){
     analysisCompleted({
      success:Boolean(state.bins),
      failures:failures.length,
      error:$('analysisError').textContent
     });
    }
  }
});
function rebuild() {
  if (!state.sources.some(s => s.bins)) return;
  for (const source of state.sources) {
    if (!source.bins || source.analysisEngine==='gemini') continue;
    const earlier=new Map(source.candidates.map(c=>[c.id,c]));
    const detected = detectHighlights(source.bins, {
      sensitivity: state.sensitivity, leadSeconds: state.leadSeconds,
      maxResults: state.maxResults, binSeconds: STEP
    }).map(item => {
      const old=earlier.get(item.id);
      return { ...item, sourceId: source.id,
        enabled: old?.enabled ?? false, rejected: old?.rejected ?? false,
        title: old?.title || item.title,
        time: old?.time ?? item.time, manualEnd: old?.manualEnd ?? null,
        zoom: normalizeSceneZoom(old?.zoom),
        zoomX: normalizeSceneFocus(old?.zoomX),zoomY: normalizeSceneFocus(old?.zoomY) };
    });
    source.candidates=restoreHighlightHistory(source,detected,window.localStorage);
  }
  syncSources();
}
document.querySelectorAll('[data-sensitivity]').forEach(button => {
  button.addEventListener('click', () => {
    state.sensitivity = button.dataset.sensitivity;
    document.querySelectorAll('[data-sensitivity]').forEach(item => {
      const active = button === item;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    rebuild();
  });
});
for (const [slider, display, key, suffix] of [
  ['leadInput','leadValue','leadSeconds','秒'],
  ['maxInput','maxValue','maxResults','件']
]) {
  $(slider).addEventListener('input', () => {
    state[key] = Number($(slider).value);
    $(display).textContent = state[key] + suffix;
    rebuild();
  });
}
function parseTime(value) {
  const parts = String(value).trim().split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some(n => !Number.isFinite(n) || n < 0)) return null;
  if (parts.slice(0,-1).some(n => !Number.isInteger(n))) return null;
  if (parts.slice(1).some(n => n >= 60)) return null;
  return Math.round(parts.reduce((s,n) => s * 60 + n, 0) * 10) / 10;
}
function clearUndoReview() {
  if (undoTimer !== null) clearTimeout(undoTimer);
  undoTimer = null;
  lastRejected = null;
  $('undoReview').hidden = true;
}
function showUndoReview(message) {
  if (undoTimer !== null) clearTimeout(undoTimer);
  $('undoReviewText').textContent = message;
  $('undoReview').hidden = false;
  undoTimer = setTimeout(clearUndoReview, UNDO_VISIBLE_MS);
}
function nextSceneAfter(current,{wasUnjudged=false}={}) {
  // Review navigation follows the currently displayed list, including judged
  // clips. Snapshot before drawResults removes a newly rejected kept card.
  const revisiting=reviewTab==='kept'||reviewTab==='reviewed';
  const visible=[...$('highlightList').querySelectorAll('.highlight-entry')];
  const at=visible.findIndex(el=>el.dataset.sceneId===current.id && el.dataset.sourceId===current.sourceId);
  const nextCard=revisiting&&at>=0?visible[at+1]:null;
  const source=nextCard?state.sources.find(src=>src.id===nextCard.dataset.sourceId):null;
  const item=source?.candidates.find(c=>c.id===nextCard.dataset.sceneId);
  const next=revisiting?(item?{source,item}:null):nextUndecided(state.sources,current,reviewTab);
  wasUnjudged=wasUnjudged||revisiting;
  drawResults();
  if (!next) {
    const kept=state.sources.some(source=>(source.candidates||[]).some(item=>item.enabled===true));
    $('reviewProgress').textContent=kept
      ?'表示中の候補を確認しました。ハイライト動画の作成へ進みます。'
      :'表示中の候補を確認しました。動画を作成するにはシーンをキープしてください。';
    // An initial final decision, OR re-judging the final previously reviewed
    // highlight, must offer Review all / Export. Editing an earlier kept
    // highlight alone must not interrupt the user before they reach the end.
    const ordinary=state.sources.filter(hasHighlightResults)
      .flatMap(src=>src.candidates||[])
      .filter(c=>!c.goalRecordId&&!c.goalVideoOwned);
    if(wasUnjudged||ordinary.at(-1)===current){
     coaching.highlightReviewFinished({
      total:ordinary.length,kept:ordinary.filter(c=>c.enabled===true).length
     });
    }
    return;
  }
  $('reviewProgress').textContent=revisiting?'次のシーンへ':'次の未判断シーンへ移動しました。';
  // Keep/Reject is a trusted user gesture on iOS. Open the next Replay
  // synchronously BEFORE requestAnimationFrame; async .click() loses Safari's
  // playback permission when the new MOV needs its first source load.
  const items=[...$('highlightList').querySelectorAll('.highlight-entry')];
  const element=items.find(entry=>entry.dataset.sourceId===next.source.id && entry.dataset.sceneId===next.item.id);
  if (!element) return;
  element.classList.add('review-next');
  autoOpeningNextReplay = true;
  try {
    element.querySelector('.play-btn')?.click();
  } finally {
    autoOpeningNextReplay = false;
  }
  // Scrolling is layout-dependent, unlike the playback gesture.
  requestAnimationFrame(()=>{
      element.scrollIntoView({behavior:'auto',block:'start'});
      // A rejected clip briefly shows a bottom Undo toast. If it would
      // cover the next card's Replay/Keep/Reject row, nudge the card up.
      requestAnimationFrame(()=>{
        const toast=$('undoReview');
        const actions=element.querySelector('.review-decision-actions');
        if(toast.hidden||!actions)return;
        const clearance=reviewUndoClearance(actions.getBoundingClientRect(),toast.getBoundingClientRect());
        if(clearance>0)window.scrollBy({top:clearance,behavior:'auto'});
      });
  });
}
function decideReview(source,item,decision) {
  const previous=judgeScene(item,decision);
  if(decision==='rejected') {
    lastRejected={item,source,previous};
    showUndoReview('「'+(item.title||'シーン')+'」を不採用にしました');
  }
  nextSceneAfter(item,{wasUnjudged:!previous.enabled&&!previous.rejected});
}
$('undoReviewButton').addEventListener('click',()=>{
  if(!lastRejected) return;
  const {item,source,previous}=lastRejected;
  restoreJudgment(item,previous);
  clearUndoReview();
  if(reviewTab==='kept')reviewTab='all';
  drawResults();
  requestAnimationFrame(()=>{
    const match=[...$('highlightList').querySelectorAll('.highlight-entry')]
      .find(entry=>entry.dataset.sourceId===source.id && entry.dataset.sceneId===item.id);
    match?.scrollIntoView({behavior:'smooth',block:'start'});
  });
});

let youtubeEditorApi;
function loadYoutubeEditorApi(){
  if(window.YT?.Player)return Promise.resolve(window.YT);
  if(youtubeEditorApi)return youtubeEditorApi;
  youtubeEditorApi=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    const previous=window.onYouTubeIframeAPIReady;
    const finish=()=>{
      clearTimeout(timeout);
      window.onYouTubeIframeAPIReady=previous;
    };
    const fail=()=>{
      finish();
      script.remove();
      youtubeEditorApi=null;
      reject(new Error('YouTubeを読み込めません。リプレイで再試行してください。'));
    };
    const timeout=setTimeout(fail,20000);
    window.onYouTubeIframeAPIReady=()=>{
      finish();
      resolve(window.YT);
      previous?.();
    };
    script.onerror=fail;
    script.src='https://www.youtube.com/iframe_api';
    document.head.append(script);
  });
  return youtubeEditorApi;
}

function row(item, index, youtube=null) {
  const source = youtube?.source || state.sources.find(s => s.id === item.sourceId);
  if (!source) return make('div','', '動画が見つかりません');
  const entry = make('div', 'highlight-entry');
  entry.dataset.sourceId=source.id;
  entry.dataset.sceneId=item.id;
  const wrap = make('div','highlight-item');
  const inline = make('div', 'inline-preview');
  inline.hidden = true;
  const badge = make('span', 'selection-label',
    item.enabled ? 'キープ済み' : item.rejected ? '不採用' : '未判断');
  const number = make('span', 'scene-number', String(index + 1).padStart(2, '0'));
  const applySelection = () => {
    entry.classList.toggle('is-selected', !!item.enabled);
    entry.classList.toggle('is-excluded', !item.enabled);
    badge.textContent = item.enabled ? 'キープ済み' : item.rejected ? '不採用' : '未判断';
    badge.classList.toggle('excluded', !item.enabled);
  };
  const play = make('button','play-btn','▶ リプレイ');
  play.type = 'button';
  play.title = '切り取り範囲をもう一度再生';
  const changed=()=>{item.highlightUserEdited=true;(youtube?.save || refreshComment)();};
  let replayVideo=null;
  let youtubeFrame=null;
  let youtubePlayer=null;
  let youtubeTimer=null;
  let frameWatchId=null;
  let teardownZoom=null;
  let replayStatus=null;
  let pauseResumeButton=null;
  let seekDrag=null;
  let playVersion=0;
  let initialReplayPrimed=false;
  let initialReplayPending=false;
  let replayListeners=[];
  const setReplayStatus=message=>{
    if(!replayStatus)return;
    replayStatus.textContent=message;
    replayStatus.hidden=!message;
  };
  const close=()=>{
    if(youtube){
      clearInterval(youtubeTimer);
      youtubeFrame=null;
      youtubePlayer?.destroy();
      youtubePlayer=null;
      replayVideo=null;
      playhead.hidden=true;
    }
    teardownZoom?.();
    teardownZoom=null;
    if(replayVideo){
      if(frameWatchId!==null && replayVideo.cancelVideoFrameCallback){
        replayVideo.cancelVideoFrameCallback(frameWatchId);
      }
      frameWatchId=null;
      playVersion++;
      initialReplayPrimed=false;
      initialReplayPending=false;
      for(const [event,handler] of replayListeners)replayVideo.removeEventListener(event,handler);
      replayListeners=[];
      // Detach the player but retain its media source for the next scene.
      sceneReplayMedia.release();
      replayVideo=null;
    }
    replayStatus=null;
    pauseResumeButton=null;
    seekDrag=null;
    inline.replaceChildren();
    inline.hidden=true;
    entry.classList.remove('preview-active');
  };
  const clampAndStop=()=>{
    if(!replayVideo || !Number.isFinite(replayVideo.duration))return;
    const bounds=replayBounds(source,item,(s,c)=>getCandidateEnd(s,c,currentClipOptions()));
    // Repeatedly seeking backwards while Safari is seeking can freeze long MOVs.
    // The start seek is performed once by restartReplay; only enforce the end.
    if(!replayVideo.seeking && replayVideo.currentTime >= bounds.end-.06){
      replayVideo.pause();
      if(Math.abs(replayVideo.currentTime-bounds.end)>.08)replayVideo.currentTime=bounds.end;
    }
    updatePlayhead();
  };
  // Safari and Chrome can update the cursor on each decoded video frame.
  // Older browsers still get updates through the standard timeupdate event.
  const watchVideoFrames=()=>{
    const video=replayVideo;
    if(!video || !video.requestVideoFrameCallback || frameWatchId!==null)return;
    const tick=()=>{
      frameWatchId=null;
      if(video!==replayVideo)return;
      clampAndStop();
      if(!video.paused)frameWatchId=video.requestVideoFrameCallback(tick);
    };
    frameWatchId=video.requestVideoFrameCallback(tick);
  };
  const updatePauseResume=()=>{
    if(!pauseResumeButton||!replayVideo)return;
    pauseResumeButton.textContent=replayVideo.paused?'▶ 再生':'⏸ 一時停止';
    pauseResumeButton.setAttribute('aria-label',replayVideo.paused?'シーンを再生':'シーンを一時停止');
  };
  const restartReplay=()=>{
    if(!replayVideo)return;
    const video=replayVideo;
    const bounds=replayBounds(source,item,(s,c)=>getCandidateEnd(s,c,currentClipOptions()));
    if(bounds.end<=bounds.start){setReplayStatus('再生範囲が不正です。開始・終了時刻を確認してください。');return;}
    if(video.readyState<1){setReplayStatus('動画を準備中です。準備後に「▶ リプレイ」を押してください。');return;}
    video.pause();
    try{video.currentTime=bounds.start;}catch(_){
      setReplayStatus('再生位置に移動できませんでした。もう一度「▶ リプレイ」を押してください。');
      return;
    }
    updatePlayhead();
    updatePauseResume();
    // Resume the iOS audio graph before requesting playback.
    void scenePreviewAudio.wake();
    const attempt=++playVersion;
    try{
      Promise.resolve(video.play()).then(()=>{
        if(replayVideo===video&&attempt===playVersion)setReplayStatus('');
      }).catch(()=>{
        if(replayVideo===video&&attempt===playVersion)
          setReplayStatus('Safariで再生が開始できませんでした。もう一度「▶ リプレイ」を押してください。');
      });
    }catch(_){
      setReplayStatus('Safariで再生が開始できませんでした。もう一度「▶ リプレイ」を押してください。');
    }
  };
  play.addEventListener('click',()=>{
    if(youtube){
      if(replayVideo){
        replayVideo.currentTime=item.time;
        replayVideo.play();
        return;
      }
      closeInlinePreview();
      const frame=document.createElement('iframe');
      youtubeFrame=frame;
      const params=new URLSearchParams({start:Math.floor(item.time),autoplay:1,
        playsinline:1,controls:0,fs:0,disablekb:1,enablejsapi:1,origin:location.origin});
      frame.title=item.title || 'シーンを再生';
      frame.allow='autoplay';
      frame.style.cssText='display:block;width:100%;height:auto;aspect-ratio:16/9;border:0';
      frame.src='https://www.youtube.com/embed/'+source.id+'?'+params;
      replayStatus=make('p','inline-caption','');
      replayStatus.setAttribute('role','status');
      const controls=make('div','scene-playback-controls');
      pauseResumeButton=make('button','scene-pause-button','▶ 再生');
      const mute=make('button','scene-mute-button','🔊');
      for(const button of [pauseResumeButton,mute]){
        button.type='button';
        button.disabled=true;
        controls.append(button);
      }
      mute.setAttribute('aria-label','音声のミュート切替');
      pauseResumeButton.onclick=()=>{
        if(!replayVideo)return;
        if(!replayVideo.paused){replayVideo.pause();return;}
        const end=getCandidateEnd(source,item,currentClipOptions());
        if(replayVideo.currentTime>=end-.1 || replayVideo.currentTime<item.time)replayVideo.currentTime=item.time;
        replayVideo.play();
      };
      mute.onclick=()=>{
        if(youtubePlayer.isMuted())youtubePlayer.unMute();
        else youtubePlayer.mute();
        mute.textContent=youtubePlayer.isMuted()?'🔇':'🔊';
      };
      inline.replaceChildren(frame,controls,replayStatus);
      inline.hidden=false;
      entry.classList.add('preview-active');
      activeInlineClose=close;
      loadYoutubeEditorApi().then(YT=>{
        if(youtubeFrame!==frame || !frame.isConnected)return;
        youtubePlayer=new YT.Player(frame,{events:{
          onReady:({target})=>{
            if(youtubeFrame!==frame)return;
            replayVideo={
              get duration(){return target.getDuration() || source.duration;},
              get paused(){return target.getPlayerState()!==1;},
              get currentTime(){return target.getCurrentTime();},
              set currentTime(time){target.seekTo(time,true);},
              readyState:1,
              play(){target.playVideo();},
              pause(){target.pauseVideo();}
            };
            replayVideo.currentTime=item.time;
            replayVideo.play();
            updatePlayhead();
            pauseResumeButton.disabled=mute.disabled=false;
            youtubeTimer=setInterval(()=>{
              if(!frame.isConnected){close();return;}
              if(!seekDrag && !replayVideo.paused && replayVideo.currentTime>=getCandidateEnd(source,item,currentClipOptions())){
                replayVideo.pause();
              }
              updatePauseResume();
              updatePlayhead();
            },100);
          },
          onError:()=>{if(youtubeFrame===frame)setReplayStatus('YouTube動画を再生できません。公開設定と埋め込み設定を確認してください。');}
        }});
      }).catch(error=>{if(youtubeFrame===frame)setReplayStatus(error.message);});
      return;
    }
    if(activeInlineClose===close && replayVideo){
      restartReplay();
      return;
    }
    closeInlinePreview();
    goalReview?.pausePlayback();
    $('preview').pause();
    const {video,sourceChanged}=sceneReplayMedia.acquire(source.id,source.objectUrl);
    replayVideo=video;
    video.className='inline-player';
    const audioMode=scenePreviewAudio.attach(video);
    void scenePreviewAudio.wake();
    // The Replay button is the playback control. Suppress iPhone's large
    // native pause overlay and keep playback inline within the clip card.
    video.controls=false;
    video.playsInline=true;
    video.setAttribute('playsinline','');
    video.setAttribute('webkit-playsinline','');
    video.disablePictureInPicture=true;
    const viewport=make('div','zoom-video-viewport');
    viewport.setAttribute('tabindex','0');
    viewport.setAttribute('role','group');
    viewport.setAttribute('aria-label','2本指で画角を拡大・縮小。拡大後は1本指で位置を移動');
    viewport.append(video);
    const tip=make('span','pinch-overlay-tip','🤏 2本指で画角調整');
    tip.setAttribute('aria-hidden','true');
    const isZoomTipSeen=()=>{try{return localStorage.getItem('peakstamp_zoom_discovered_v1')==='yes';}catch{return false;}};
    const markZoomTipSeen=()=>{try{localStorage.setItem('peakstamp_zoom_discovered_v1','yes');}catch{}};
    tip.hidden=isZoomTipSeen()||normalizeSceneZoom(item.zoom)>1;
    viewport.append(tip);
    const zoomRow=make('div','scene-pinch-toolbar');
    const zoomHint=make('span','scene-pinch-hint','2本指で画角調整');
    const zoomValue=make('output','scene-pinch-value');
    zoomRow.append(zoomHint,zoomValue);
    const playbackRow=make('div','scene-playback-controls');
    pauseResumeButton=make('button','scene-pause-button','⏸ 一時停止');
    pauseResumeButton.type='button';
    pauseResumeButton.setAttribute('aria-label','シーンを一時停止');
    const mute=make('button','scene-mute-button','🔊');
    mute.type='button';
    mute.setAttribute('aria-label','音声をミュート');
    const volumeLabel=make('label','scene-volume-label','音量');
    const volumeSlider=make('input','scene-volume-slider');
    volumeSlider.type='range';
    volumeSlider.min='0';volumeSlider.max='100';volumeSlider.step='5';
    volumeSlider.value=String(scenePreviewAudio.level);
    volumeSlider.setAttribute('aria-label','シーン確認の音量');
    const volumeValue=make('output','scene-volume-value',scenePreviewAudio.level+'%');
    volumeLabel.append(volumeSlider,volumeValue);
    playbackRow.append(pauseResumeButton,mute,volumeLabel);
    volumeLabel.hidden=!audioMode.canAdjust;
    volumeSlider.disabled=!audioMode.canAdjust;
    mute.title='確認時の音声切り替え（完成MP4の音声は変わりません）';
    const updateVolumeUI=()=>{
      const v=scenePreviewAudio.level;
      volumeSlider.value=String(v);volumeValue.textContent=v+'%';
      mute.textContent=v===0?'🔇':'🔊';
      mute.setAttribute('aria-label',v===0?'音声のミュートを解除':'音声をミュート');
    };
    let lastAudibleVolume=Math.max(5,scenePreviewAudio.level);
    volumeSlider.addEventListener('input',()=>{
      const amount=scenePreviewAudio.setLevel(Number(volumeSlider.value));
      if(amount>0)lastAudibleVolume=amount;
      void scenePreviewAudio.wake();
      updateVolumeUI();
    });
    mute.addEventListener('click',()=>{
      if(scenePreviewAudio.level>0){
        lastAudibleVolume=scenePreviewAudio.level;
        scenePreviewAudio.setLevel(0);
      }else scenePreviewAudio.setLevel(lastAudibleVolume);
      void scenePreviewAudio.wake();
      updateVolumeUI();
    });
    pauseResumeButton.addEventListener('click',()=>{
      const player=replayVideo;
      if(!player)return;
      const bounds=replayBounds(source,item,(s,c)=>getCandidateEnd(s,c,currentClipOptions()));
      toggleScenePreviewPlayback(player,bounds,{
        restart:restartReplay,
        onBeforePlay:()=>{void scenePreviewAudio.wake();},
        onError:()=>{if(replayVideo===player)
          setReplayStatus('再生できませんでした。もう一度お試しください。');}
      });
      updatePauseResume();
    });
    updateVolumeUI();
    updatePauseResume();
    replayStatus=make('p','inline-caption','動画を準備しています…');
    replayStatus.setAttribute('role','status');
    replayStatus.setAttribute('aria-live','polite');
    inline.replaceChildren(viewport,zoomRow,playbackRow,replayStatus);
    const match=confirmedCard(source,window.localStorage);
    if(match){
      const label=make('button','goal-match-card',sourceDisplayName(source)+'｜'+match.a+' 対 '+match.b);
      label.type='button';
      label.addEventListener('click',()=>reviewMatches(()=>{}));
      inline.prepend(label);
    }
    teardownZoom=attachScenePinchEditor({
      viewport,video,read:()=>({
        zoom:normalizeSceneZoom(item.zoom),
        zoomX:normalizeSceneFocus(item.zoomX),zoomY:normalizeSceneFocus(item.zoomY)
      }),
      write:next=>{
        item.zoom=next.zoom;item.zoomX=next.zoomX;item.zoomY=next.zoomY;
        if(normalizeSceneZoom(item.zoom)>1.02){markZoomTipSeen();tip.hidden=true;}
      },
      commit:()=>changed(),
      readout:zoomValue
    });
    inline.hidden=false;
    entry.classList.add('preview-active');
    activeInlineClose=close;
    const on=(event,handler)=>{
      video.addEventListener(event,handler);
      replayListeners.push([event,handler]);
    };
    on('loadedmetadata',()=>{
      if(initialReplayPending){
        initialReplayPending=false;
        if(!initialReplayPrimed)return;
        // The first play() was requested inside the actual Replay tap.
        // Seek on metadata WITHOUT pause/replay: Safari would lose activation.
        initialReplayPrimed=false;
        const bounds=replayBounds(source,item,(s,c)=>getCandidateEnd(s,c,currentClipOptions()));
        try{video.currentTime=bounds.start;updatePlayhead();}
        catch(_){setReplayStatus('再生開始位置に移動できませんでした。▶ リプレイを再度押してください。');}
      }else restartReplay();
    });
    on('timeupdate',clampAndStop);
    on('seeked',clampAndStop);
    on('play',()=>{updatePlayhead();updatePauseResume();watchVideoFrames();});
    on('playing',()=>{setReplayStatus('');updatePauseResume();});
    on('pause',()=>{updatePlayhead();updatePauseResume();});
    on('waiting',()=>setReplayStatus('動画の再生位置を準備しています…'));
    on('error',()=>setReplayStatus('元動画を再生できません（メディアエラー '+(video.error?.code||'不明')+'）。MOVの形式を確認してください。'));
    // sourceChanged is only true on first load or when switching files.
    // For consecutive scenes of the same MOV, no src reassignment or load().
    if(!sourceChanged && video.readyState>=1)restartReplay();
    else{
      // New MOVs were previously first played from loadedmetadata, an async
      // callback outside the trusted iPhone touch gesture. Prime play NOW;
      // loadedmetadata will seek while this play request is still active.
      initialReplayPending=true;
      initialReplayPrimed=true;
      const attempt=++playVersion;
      try{
        void scenePreviewAudio.wake();
        Promise.resolve(video.play()).catch(error=>{
          if(replayVideo!==video||attempt!==playVersion)return;
          initialReplayPrimed=false;
          setReplayStatus('Safariで自動再生できませんでした。▶ リプレイをもう一度押してください。'+
            (error?.name?'（'+error.name+'）':''));
        });
      }catch(error){
        initialReplayPrimed=false;
        setReplayStatus('Safariで自動再生できませんでした。▶ リプレイをもう一度押してください。');
      }
    }
    if (!autoOpeningNextReplay) {
      inline.scrollIntoView({behavior:'smooth',block:'nearest'});
    }
  });
  const fields = make('div','item-fields');
  const timeRow = make('div','time-row');
  const time = make('input','time-input');
  time.type = 'text';
  time.value = formatTimelineTime(item.time);
  time.setAttribute('aria-label','タイムスタンプ');
  time.addEventListener('change', () => {
    const seconds = parseTime(time.value);
    if (seconds === null || seconds >= source.duration ||
      (Number.isFinite(item.manualEnd) && seconds >= item.manualEnd - .24)) {
      time.value = formatTimelineTime(item.time);
    } else {
      item.time = seconds;
      renderRange();
      changed();
    }
  });
  timeRow.append(number, badge);
  const score = make('span','score',item.origin==='gemini'
    ? 'Gemini · '+formatTime(item.peakSeconds)
      +(item.geminiQuote?' · 「'+item.geminiQuote.slice(0,24)+(item.geminiQuote.length>24?'…':'')+'」':'')
    : item.origin==='manual' ? '採用時刻 · '+formatTimelineTime(item.peakSeconds)
    : 'ピーク ' + Math.round(item.peakSeconds) + '秒 / ' + item.db + 'dBFS');
  score.title=item.origin==='gemini'?String(item.geminiQuote||item.geminiReason||''):'';
  const titleGroup=make('div','play-label-group');
  const titleLabel=make('label','play-label-caption','プレイ内容');
  const titleSelect=make('select','play-label-select');
  titleSelect.setAttribute('aria-label','プレイ内容を選択');
  for(const value of PLAY_LABELS){
    const opt=make('option','',value);
    opt.value=value;
    titleSelect.append(opt);
  }
  const customOption=make('option','','その他（自由入力）');
  customOption.value='__custom__';
  titleSelect.append(customOption);
  const title=make('input','title-input');
  title.type='text';
  title.maxLength=100;
  title.setAttribute('aria-label','プレイ内容の自由入力');
  const labelIsPreset=PLAY_LABELS.includes(item.title);
  titleSelect.value=labelIsPreset ? item.title : '__custom__';
  title.value=item.title || DEFAULT_PLAY_LABEL;
  title.hidden=labelIsPreset;
  titleSelect.addEventListener('change',()=>{
    if(titleSelect.value==='__custom__'){
      title.hidden=false;
      title.focus();
    } else {
      title.hidden=true;
      item.title=titleSelect.value;
      title.value=item.title;
      changed();
    }
  });
  title.addEventListener('input',()=>{
    item.title=title.value;
    changed();
  });
  titleGroup.append(titleLabel,titleSelect,title);
  // Keep metadata/editor logic for compatibility; play classification is unused
  // in the current highlight-video workflow and intentionally hidden.
  titleGroup.hidden = true;

  const rangeEditor=make('div','range-editor');
  const rangeHeading=make('div','range-heading');
  const rangeTitle=make('strong','range-title','切り取り範囲');
  const currentReadout=make('span','range-current','再生位置 —');
  rangeHeading.append(rangeTitle,currentReadout);
  const markerLegend=make('div','range-legend');
  const legendStart=make('span','range-start-label');
  const legendPeak=make('span','range-peak-label');
  const legendEnd=make('span','range-end-label');
  markerLegend.append(legendStart,legendPeak,legendEnd);
  const track=make('div','range-track interactive-range');
  track.setAttribute('aria-label','共通タイムライン：緑と紫で切り抜き、白で再生位置を調整');
  const fill=make('div','range-fill');
  const startDot=make('button','range-dot range-start range-handle');
  const peakDot=make('span','range-dot range-peak');
  const endDot=make('button','range-dot range-end range-handle');
  const playhead=make('button','range-playhead');
  playhead.type='button';
  playhead.setAttribute('role','slider');
  playhead.setAttribute('aria-label','白いハンドル：再生位置');
  playhead.setAttribute('aria-orientation','horizontal');
  playhead.setAttribute('tabindex','0');
  startDot.type='button';
  endDot.type='button';
  playhead.hidden=true;
  startDot.setAttribute('aria-label','切り取り開始位置を調整');
  endDot.setAttribute('aria-label','切り取り終了位置を調整');
  startDot.setAttribute('role','slider');
  endDot.setAttribute('role','slider');
  startDot.setAttribute('aria-orientation','horizontal');
  endDot.setAttribute('aria-orientation','horizontal');
  track.append(fill,startDot,peakDot,endDot,playhead);
  const rangeHint=make('p','range-hint','緑・紫＝切り抜き ／ 白＝再生位置（左右にドラッグ）');
  const rangeInputs=make('div','range-inputs');
  const startBox=make('div','range-field');
  startBox.append(make('label','', '開始'));
  const endBox=make('div','range-field');
  const endLabel=make('label','range-auto-label','終了（ピーク＋2秒）');
  const endInput=make('input','range-time');
  endInput.type='text';
  endInput.inputMode='text';
  endInput.setAttribute('aria-label','切り取り終了時刻');
  endBox.append(endLabel);
  startBox.append(time);
  endBox.append(endInput);
  rangeInputs.append(startBox,endBox);
  const exactTimes=make('details','exact-times');
  exactTimes.append(make('summary','','時刻を入力'),rangeInputs);
  if(youtube)rangeEditor.append(rangeHeading,track,rangeHint);
  else rangeEditor.append(rangeHeading,markerLegend,track,rangeHint,exactTimes);
  let dragging=null;
  let fineTimer=null;
  const clearFineTimer=()=>{
    if(fineTimer!==null) clearTimeout(fineTimer);
    fineTimer=null;
  };
  const applyBoundary=(edge,value)=>{
    const end=getCandidateEnd(source,item,currentClipOptions());
    const adjusted=clampTimelineEdge(edge,value,item.time,end,source.duration);
    if(edge==='start'){
      item.time=adjusted;
      time.value=formatTimelineTime(adjusted);
    }else{
      item.manualEnd=adjusted;
      endInput.value=formatTimelineTime(adjusted);
    }
    renderRange();
  };
  const startDrag=(edge,handle,event)=>{
    if(event.button!==undefined && event.button!==0)return;
    event.preventDefault();
    event.stopPropagation();
    clearFineTimer();
    const end=getCandidateEnd(source,item,currentClipOptions());
    const window=clipMarkerPositions(item.time,item.peakSeconds,end,source.duration);
    const origin=edge==='start'?item.time:end;
    dragging={edge,pointerId:event.pointerId,initialX:event.clientX,lastX:event.clientX,
      origin,window,moved:false,fine:false,fineAnchorX:event.clientX,fineAnchorTime:origin};
    try{handle.setPointerCapture?.(event.pointerId);}catch{}
    handle.classList.add('dragging');
    fineTimer=setTimeout(()=>{
      if(!dragging || dragging.pointerId!==event.pointerId || dragging.moved)return;
      dragging.fine=true;
      dragging.fineAnchorX=dragging.lastX;
      dragging.fineAnchorTime=dragging.edge==='start'
        ? item.time:getCandidateEnd(source,item,currentClipOptions());
      rangeHint.textContent='微調整中：0.1秒単位で動かせます';
      track.classList.add('is-fine');
    },450);
  };
  const moveDrag=(event)=>{
    if(!dragging || dragging.pointerId!==event.pointerId)return;
    event.preventDefault();
    const rect=track.getBoundingClientRect();
    dragging.lastX=event.clientX;
    if(Math.abs(event.clientX-dragging.initialX)>7 && !dragging.fine){
      dragging.moved=true;
      clearFineTimer();
    }
    const seconds=dragging.fine
      ? Math.round((dragging.fineAnchorTime+
          (event.clientX-dragging.fineAnchorX)/Math.max(1,rect.width)*4)*10)/10
      : timelineTimeAt(event.clientX,rect,dragging.window.left,dragging.window.right,0.25);
    applyBoundary(dragging.edge,seconds);
  };
  const finishDrag=(event)=>{
    if(!dragging || dragging.pointerId!==event.pointerId)return;
    event.preventDefault();
    event.stopPropagation();
    clearFineTimer();
    const handle=dragging.edge==='start'?startDot:endDot;
    try{handle.releasePointerCapture?.(event.pointerId);}catch{}
    handle.classList.remove('dragging');
    dragging=null;
    track.classList.remove('is-fine');
    rangeHint.textContent='緑・紫＝切り抜き ／ 白＝再生位置（左右にドラッグ）';
    renderRange();
    changed();
  };
  for(const [edge,handle] of [['start',startDot],['end',endDot]]){
    handle.addEventListener('pointerdown',event=>startDrag(edge,handle,event));
    handle.addEventListener('pointermove',moveDrag);
    handle.addEventListener('pointerup',finishDrag);
    handle.addEventListener('pointercancel',finishDrag);
    handle.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
      event.preventDefault();
      const diff=(event.key==='ArrowRight'?1:-1)*(event.shiftKey?0.1:0.25);
      const current=edge==='start'?item.time:getCandidateEnd(source,item,currentClipOptions());
      applyBoundary(edge,Math.round((current+diff)*100)/100);
      changed();
    });
  }
  // One timeline: green/purple change export boundaries, white/playhead or
  // empty track changes playback only. During swipe we update the visual
  // cursor without seeking; on release make ONE seek for large iPhone MOV.
  const replaySeekPosition=x=>{
    const end=getCandidateEnd(source,item,currentClipOptions());
    const window=clipMarkerPositions(item.time,item.peakSeconds,end,source.duration);
    return Math.max(item.time,Math.min(end,
      timelineTimeAt(x,track.getBoundingClientRect(),window.left,window.right,0.1)));
  };
  const commitReplaySeek=seconds=>{
    if(!replayVideo || replayVideo.readyState<1)return;
    const bounds=replayBounds(source,item,(src,c)=>getCandidateEnd(src,c,currentClipOptions()));
    const player=replayVideo;
    if(youtube){
      player.currentTime=Math.max(bounds.start,Math.min(bounds.end,seconds));
      player.play();
      updatePlayhead();
      return;
    }
    const at=seekScenePreview(player,seconds,bounds,{
      autoPlay:true,
      onBeforePlay:()=>{void scenePreviewAudio.wake();},
      onError:()=>{if(replayVideo===player)
        setReplayStatus('移動しましたが再生できません。▶ 再生を押してください。');}
    });
    if(at===null)setReplayStatus('再生位置を移動できませんでした。');
    updatePauseResume();
    updatePlayhead();
  };
  track.addEventListener('pointerdown',event=>{
    if(!replayVideo || replayVideo.readyState<1 || dragging ||
      event.target===startDot || event.target===endDot ||
      (event.button!==undefined && event.button!==0))return;
    event.preventDefault();
    replayVideo.pause();
    updatePauseResume();
    seekDrag={id:event.pointerId,previewTime:replaySeekPosition(event.clientX)};
    try{track.setPointerCapture?.(event.pointerId);}catch(_){}
    rangeHint.textContent='再生位置を移動中… 指を離すとその位置から再生します';
    updatePlayhead();
  });
  track.addEventListener('pointermove',event=>{
    if(!seekDrag || seekDrag.id!==event.pointerId)return;
    event.preventDefault();
    seekDrag.previewTime=replaySeekPosition(event.clientX);
    updatePlayhead();
  });
  const finishReplaySeek=(event,cancelled=false)=>{
    if(!seekDrag || seekDrag.id!==event.pointerId)return;
    event.preventDefault();
    const target=seekDrag.previewTime;
    seekDrag=null;
    try{track.releasePointerCapture?.(event.pointerId);}catch(_){}
    rangeHint.textContent='緑・紫＝切り抜き ／ 白＝再生位置（左右にドラッグ）';
    if(!cancelled)commitReplaySeek(target);
    updatePlayhead();
  };
  track.addEventListener('pointerup',event=>finishReplaySeek(event));
  track.addEventListener('pointercancel',event=>finishReplaySeek(event,true));
  playhead.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    const at=replayVideo&&Number.isFinite(replayVideo.currentTime)
      ? replayVideo.currentTime:item.time;
    commitReplaySeek(at+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?.1:1));
  });
  fields.append(timeRow, titleGroup, score);
  const updatePlayhead=()=>{
    const current=seekDrag?.previewTime ?? (replayVideo&&Number.isFinite(replayVideo.currentTime)
      ? replayVideo.currentTime:item.time);
    currentReadout.textContent=replayVideo
      ? '再生位置 '+formatTimelineTime(current) : '再生位置 —';
    playhead.hidden=!replayVideo;
    const end=getCandidateEnd(source,item,currentClipOptions());
    const window=dragging?.window || clipMarkerPositions(item.time,item.peakSeconds,end,source.duration);
    const percent=Math.max(0,Math.min(100,(current-window.left)/
      Math.max(0.001,window.right-window.left)*100));
    playhead.style.left=percent+'%';
    playhead.classList.toggle('is-playing',Boolean(replayVideo && !replayVideo.paused && !seekDrag));
    const at= Math.round(current*10)/10;
    playhead.setAttribute('aria-valuemin',String(item.time));
    playhead.setAttribute('aria-valuemax',String(end));
    playhead.setAttribute('aria-valuenow',String(at));
    playhead.setAttribute('aria-valuetext',formatTimelineTime(at));
  };
  const renderRange=()=>{
    const end=getCandidateEnd(source,item,currentClipOptions());
    const p=dragging?.window || clipMarkerPositions(item.time,item.peakSeconds,end,source.duration);
    const pc=x=>Math.max(0,Math.min(100,(x-p.left)/Math.max(0.001,p.right-p.left)*100));
    const a=pc(item.time),b=pc(end);
    fill.style.left=a+'%';
    fill.style.width=Math.max(0,b-a)+'%';
    startDot.style.left=a+'%';
    peakDot.style.left=pc(item.peakSeconds)+'%';
    endDot.style.left=b+'%';
    legendStart.textContent='開始 '+formatTimelineTime(item.time);
    legendPeak.textContent='ピーク '+formatTimelineTime(item.peakSeconds);
    legendEnd.textContent='終了 '+formatTimelineTime(end);
    time.value=formatTimelineTime(item.time);
    endInput.value=formatTimelineTime(end);
    endLabel.textContent=Number.isFinite(item.manualEnd)?'終了（手動）':'終了（ピーク＋2秒）';
    for(const [handle,now,min,max] of [
      [startDot,item.time,0,Math.max(0,end-.3)],
      [endDot,end,item.time+.3,source.duration]
    ]){
      handle.setAttribute('aria-valuemin',String(Math.max(0,min)));
      handle.setAttribute('aria-valuemax',String(Math.max(0,max)));
      handle.setAttribute('aria-valuenow',String(Math.round(now*10)/10));
      handle.setAttribute('aria-valuetext',formatTimelineTime(now));
    }
    updatePlayhead();
  };
  endInput.addEventListener('change',()=>{
    const seconds=parseTime(endInput.value);
    if(seconds===null || seconds<=item.time+.29 || seconds>source.duration){
      renderRange();
      return;
    }
    item.manualEnd=seconds;
    renderRange();
    changed();
  });
  renderRange();

  const remove = make('button','delete-btn','×');
  remove.type = 'button';
  remove.title = '候補を削除';
  remove.addEventListener('click', () => {
    if (activeInlineClose === close) closeInlinePreview();
    source.candidates = source.candidates.filter(x => x !== item);
    if (!source.candidates.length) saveHighlightHistory(source,window.localStorage,{allowEmpty:true});
    syncSources();
  });
  const missedGoal=make('button','missed-goal-add','＋ このシーンをゴールとして追加');
  missedGoal.type='button';
  missedGoal.addEventListener('click',()=>{
   closeInlinePreview();
   workflow.setStage('edit',{scroll:false});
   goalReview.addFromScene(source,Number.isFinite(item.peakSeconds)?item.peakSeconds:item.time);
  });
  wrap.append(missedGoal);
  const actions=make('div','review-decision-actions');
  const keep=make('button','review-keep','✓ キープ');
  keep.type='button';
  const reject=make('button','review-reject','✕ 不採用');
  reject.type='button';
  keep.addEventListener('click',()=>youtube?youtube.decide(item,'kept'):decideReview(source,item,'kept'));
  reject.addEventListener('click',()=>youtube?youtube.decide(item,'rejected'):decideReview(source,item,'rejected'));
  actions.append(play,keep,reject);
  if(!youtube)timeRow.append(remove);
  const kindLabel=make('small','highlight-kind-label',highlightKindLabel(item));
  kindLabel.setAttribute('aria-label','シーン分類：'+kindLabel.textContent);
  wrap.append(fields,kindLabel,actions);
  const nearbyGoals=youtube?[]:goalReview?.nearby(source,item.peakSeconds,item.time,
    getCandidateEnd(source,item,currentClipOptions()))||[];
  if(nearbyGoals.length){
    const annotated=nearbyGoals.filter(goal=>goal.origin==='audio'||goal.origin==='manual');
    const goalBadge=make('button','scene-goal-note',
      '🎙 近くのゴール記録 '+annotated.length+'件 — '+annotated
      .map(x=>x.scorer||'得点者未確定').join('／')+'（タップして確認）');
    goalBadge.type='button';
    goalBadge.addEventListener('click',()=>goalReview.openAt(source,nearbyGoals[0].timeSeconds));
    wrap.append(goalBadge);
  }
  // Three review actions share one row immediately above the inline video.
  entry.append(wrap,inline,rangeEditor);
  if(youtube){
    rangeEditor.hidden=false;
    rangeHint.textContent='緑と紫で切り取り範囲を調整。リプレイ中は白で再生位置を移動';
  }
  applySelection();
  return entry;
}
function refreshComment() {
  for(const source of state.sources)saveHighlightHistory(source,window.localStorage);
  const byTime=new Map(state.sources.map((source,index)=>[source.id,index]));
  const selected = state.candidates.filter(item => item.enabled).slice()
    .sort((a,b)=>(byTime.get(a.sourceId)??0)-(byTime.get(b.sourceId)??0)||
      (Number(a.time)||0)-(Number(b.time)||0));
  $('exportEditData').disabled = !buildMultiClipPlan(state.sources,currentClipOptions()).length || state.working || state.exporting || state.geminiProcessing;
  const isMulti = state.sources.length > 1;
  const perSource=sourceTimestampComments(state.sources);
  $('commentText').value = perSource.filter(x=>x.text).map(x=>x.text).join('\n\n');
  $('selectedCount').textContent = String(selected.length);
  const summary = $('selectedSummary');
  summary.replaceChildren(...selected.map((item,i)=>{
    const src = state.sources.find(s => s.id === item.sourceId);
    const chip=make('span','selected-chip', String(i+1) + '. ' +
      (isMulti ? sourceDisplayName(src) + ' · ' : '') +
      formatTime(item.time));
    chip.append(make('small','highlight-kind-label',highlightKindLabel(item)));
    return chip;
  }));
  summary.hidden = selected.length === 0;
  updateMontageEditor(state);
  youtubeOrganizer?.save();youtubeOrganizer?.refresh();youtubeMirror?.refresh();
}
function drawResults() {
  closeInlinePreview();
  const elements = [];
  let pos = 0;
  for (const source of state.sources) {
    if (!hasHighlightResults(source)) continue;
    const heading = make('div','source-scenes-header');
    const headTitle=make('div','source-scenes-name');
    const matchCard=confirmedCard(source,window.localStorage);
    const cardButton=make('button','goal-match-card',sourceDisplayName(source)+(matchCard?'｜'+matchCard.a+' 対 '+matchCard.b:' · 試合を確認'));
    cardButton.type='button';
    cardButton.addEventListener('click',()=>reviewMatches(()=>{}));
    headTitle.append(cardButton,
      make('small','',source.candidates.length+'件の候補'));
    const copy=make('button','source-copy','この動画の時刻をコピー');
    copy.type='button';
    copy.hidden=true; // YouTube timestamp feature is dormant, not deleted.
    copy.addEventListener('click', async()=>{
      const current=sourceTimestampComments([source])[0];
      if(!current?.text){
        copy.textContent='キープした候補がありません'; return;
      }
      try { await navigator.clipboard.writeText(current.text); copy.textContent='✓ コピーしました'; }
      catch { $('commentText').value=current.text; $('commentText').focus();$('commentText').select();copy.textContent='下のテキストをコピー'; }
    });
    // Keep and Reject both remove a scene from the undecided queue.
    // Kept scenes remain available in the dedicated Keep tab.
    const visible=source.candidates.filter(candidate=>sceneInReviewTab(candidate,reviewTab));
    if (visible.length === 0) { pos += source.candidates.length; continue; }
    headTitle.querySelector('small').textContent=visible.length+'件を表示';
    heading.append(headTitle,copy);
    elements.push(heading);
    for (const candidate of visible) elements.push(row(candidate, pos++,source.youtubeId?{source,save:refreshComment,decide:(item,decision)=>decideReview(source,item,decision)}:null));
  }
  $('highlightList').replaceChildren(...elements);
  const keptCount=state.candidates.filter(x=>x.enabled).length;
  const remainingCount=state.candidates.filter(x=>sceneInReviewTab(x)).length;
  $('tabAllCount').textContent=String(remainingCount);
  $('tabOtherCount').textContent=String(state.candidates.filter(x=>sceneInReviewTab(x,'other')).length);
  $('tabKeptCount').textContent=String(keptCount);
  $('tabReviewedCount').textContent=String(state.candidates.length);
  $('reviewEmpty').hidden=reviewTab!=='kept' || keptCount>0;
  if(reviewTab==='all' && remainingCount===0 && state.candidates.length>0){
    $('reviewProgress').textContent='優先候補を確認しました。キープ済みや「その他の候補」も確認できます。';
  }
  document.querySelectorAll('[data-review-tab]').forEach(button=>{
    const selected=button.dataset.reviewTab===reviewTab;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
  $('resultCount').textContent = String(state.candidates.filter(primaryHighlight).length);
  $('emptyResults').hidden = state.candidates.length > 0 || state.candidates.some(x=>x.rejected===true);
  $('waveEnd').textContent = formatTime(state.duration);
  $('waveCanvas').hidden=!state.bins;
  $('analysisCoverage').textContent='解析・履歴あり '+state.sources.filter(s=>s.bins?.length||s.highlightHistoryLoaded||s.youtubeId&&s.analyzed).length+'/'+state.sources.length+'本 · 時間取得済み '+state.sources.filter(s=>s.duration>0).length+'/'+state.sources.length+'本 · 表示時間 '+formatTime(state.duration)+'（未取得分を除く）';
  refreshComment();
  requestAnimationFrame(drawWave);
}
function drawWave() {
  const canvas = $('waveCanvas');
  if (!state.bins || !canvas.getClientRects().length) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const context = canvas.getContext('2d');
  context.scale(dpr, dpr);
  context.strokeStyle = '#35526a';
  context.beginPath(); context.moveTo(0, height / 2);
  context.lineTo(width, height / 2); context.stroke();
  const bins = state.bins;
  const max = bins.reduce((v,b) => Math.max(v, b.rms), .015);
  for (let x = 0; x < width; x += 2) {
    const start = Math.floor(x / width * bins.length);
    const end = Math.min(bins.length, Math.ceil((x + 2) / width * bins.length));
    let loudest = 0;
    for (let i = start; i < end; i++) loudest = Math.max(loudest,bins[i].rms);
    const h = Math.min(height * .44, (loudest / max) * height * .43 + 1);
    context.strokeStyle = '#47aac1';
    context.lineWidth = 1.7;
    context.beginPath(); context.moveTo(x,height/2-h);
    context.lineTo(x,height/2+h); context.stroke();
  }
  for (const item of state.candidates) {
    const source = state.sources.find(s => s.id === item.sourceId);
    const x = ((source?.offset || 0) + item.peakSeconds) / Math.max(1,state.duration) * width;
    context.strokeStyle = '#ffb773';
    context.lineWidth = 2;
    context.beginPath(); context.moveTo(x,7); context.lineTo(x,height-7); context.stroke();
  }
}
window.addEventListener('resize', () => { if (state.bins) requestAnimationFrame(drawWave); });
$('waveCanvas').addEventListener('click', e => {
  if (!state.bins) return;
  const r = $('waveCanvas').getBoundingClientRect();
  const offsetSeconds = Math.max(0, Math.min(state.duration,
    (e.clientX - r.left) / r.width * state.duration));
  const source = [...state.sources].reverse().find(s =>
    s.bins && s.offset <= offsetSeconds);
  if (!source) return;
  const localTime = Math.min(source.duration, Math.max(0, offsetSeconds - source.offset));
  const closest = source.candidates.reduce((best,item) =>
    !best || Math.abs(item.time - localTime) < Math.abs(best.time - localTime) ? item : best, null);
  if (!closest) return;
  if(reviewTab==='kept'){
    reviewTab='all';
    drawResults();
  }
  const target=[...$('highlightList').querySelectorAll('.highlight-entry')]
    .find(entry=>entry.dataset.sourceId===source.id && entry.dataset.sceneId===closest.id);
  target?.querySelector('.play-btn')?.click();
});
window.addEventListener('montage-settings-changed', () => {
  if (youtubeMode||state.sources.some(hasHighlightResults)) drawResults();
});
document.querySelectorAll('[data-review-tab]').forEach(button=>{
  button.addEventListener('click',()=>{
    reviewTab=['all','kept','reviewed','other'].includes(button.dataset.reviewTab)
      ?button.dataset.reviewTab:'all';
    if(youtubeMode||state.sources.some(hasHighlightResults))drawResults();
  });
});
$('copyButton').addEventListener('click', async () => {
  const comment = $('commentText').value;
  if (!comment.trim()) {
    $('copyStatus').textContent = 'コピーする候補がありません';
    return;
  }
  try {
    if (navigator.clipboard && isSecureContext) {
      await navigator.clipboard.writeText(comment);
    } else {
      $('commentText').focus();
      $('commentText').select();
      if (!document.execCommand('copy')) throw Error('unsupported');
    }
    $('copyStatus').textContent = 'コピーしました。YouTubeのコメント欄に貼り付けてください。';
  } catch {
    $('commentText').focus();
    $('commentText').select();
    $('copyStatus').textContent = 'テキストを選択しました。コピーしてください。';
  }
});


window.addEventListener('gemini-results-updated',()=>{syncSources();});
window.addEventListener('gemini-processing-state',()=>{
  const locked=state.geminiProcessing||state.working||state.exporting;
  workflow.autoAdvance({busy:locked});
  $('fileInput').disabled=locked;
  $('changeFile').disabled=locked;
  $('addFiles').disabled=locked;
  $('analyzeButton').disabled=locked||!state.sources.length;
  renderSourceList();
  refreshComment();
});
window.addEventListener('montage-export-state', event => {
  state.exporting = !!event.detail?.working;
  $('fileInput').disabled = state.exporting || state.working || state.geminiProcessing;
  $('changeFile').disabled = state.exporting || state.working || state.geminiProcessing;
  $('addFiles').disabled = state.exporting || state.working || state.geminiProcessing;
  $('analyzeButton').disabled = state.exporting || state.working || state.geminiProcessing || !state.sources.length;
  renderSourceList();
  refreshAIReview(state);
});

$('lineShareCopy').addEventListener('click',async()=>{
  const url=lineShareUrl(window.location.href);
  const fallback=$('lineShareFallback');
  fallback.hidden=true;
  try {
    if(!navigator.clipboard?.writeText)throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(url);
    $('lineShareStatus').textContent='コピーしました。LINEのトークに貼り付けてください。';
  } catch {
    // Safari can deny clipboard access. Keep a selectable URL in the page.
    fallback.value=url;
    fallback.hidden=false;
    fallback.focus();
    fallback.select();
    $('lineShareStatus').textContent='URLを選択しました。コピーしてLINEに貼り付けてください。';
  }
});

let completedTransfer = null;
let transferError='';
async function saveHSJson(){
 const status=$('hsJsonReminderStatus')||$('exportEditStatus');
 if(transferError){status.textContent=transferError;return false;}
 try{
  const plan=buildMultiClipPlan(state.sources,currentClipOptions());
  if(!plan.length){
   status.textContent='保存するキープ済みシーンがありません。';
   return false;
  }
  const payload=completedTransfer || createEditTransfer(state.sources,plan);
  const name='PeakStamp_HS_'+new Date().toISOString().slice(0,10)+'.json';
  const file=new File([JSON.stringify(payload,null,2)],name,{type:'application/json'});
  if(typeof navigator!=='undefined'&&navigator.share&&
    (!navigator.canShare||navigator.canShare({files:[file]}))){
   await navigator.share({files:[file],title:'HS向け編集データ'});
   status.textContent='共有先で「ファイルに保存」またはLINEを選んで幹事に送ってください。';
  }else{
   const url=URL.createObjectURL(file);
   const link=document.createElement('a');
   link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
   status.textContent='JSONをダウンロードしました。「ファイル」に保存して幹事へ共有してください。';
  }
  return true;
 }catch(e){
  status.textContent=e?.name==='AbortError'?'共有はキャンセルされました。':
   '保存できませんでした：'+(e?.message||String(e));
  return false;
 }
}
$('hsJsonShareFinal').addEventListener('click',()=>{void saveHSJson();});
$('exportEditData').addEventListener('click',()=>{
  const status=$('exportEditStatus');
  status.textContent='';
  try {
    const plan=buildMultiClipPlan(state.sources,currentClipOptions());
    const payload=createEditTransfer(state.sources,plan);
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download='PeakStamp_Edit_'+new Date().toISOString().slice(0,10)+'.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    status.textContent=plan.length+'シーンの編集データを書き出しました（元動画は含まれません）。';
  } catch(e) { status.textContent='書き出し失敗：'+(e?.message||String(e)); }
});

initMontageEditor(state,{
 onTransfer:(payload,error)=>{completedTransfer=payload;transferError=error;},
 onComplete:()=>coaching.exportFinished(),
 onFailure:message=>coaching.exportFailed(message)
});
youtubeMirror=initYouTubeMirror(state,{getPlan:()=>buildMultiClipPlan(state.sources,currentClipOptions())});
initWhisperExperiment(state);
initAIReview(state);
initVideoExplore(state);
initCloudAudioPilot(state);
if(!youtubeMode)initGeminiPrimary(state,{decodeAudio:decodeStreaming,commitResults:commitGeminiResults,
 onComplete:analysisCompleted
});
const goalReview=initGoalStatsReview(state,{
  loadYouTubeAPI:loadYoutubeEditorApi,
  // Avoid rebuilding every regular scene (and interrupting its video decoder)
  // when the organizer edits a name or verifies a goal.
  onUpdate:()=>{youtubeMirror?.refresh();},
  onSourceReady:()=>syncSources(),
  onEditMatch:()=>reviewMatches(()=>{}),
  onVideoReviewCompleted:openPendingHighlights,
  onBeforePlay:()=>{
    closeInlinePreview();
    // Free the competing decoder before playing large local iPhone MOV files.
    // Goal review owns one persistent player and reuses it for every goal.
    sceneReplayMedia.dispose();
    $('preview').pause();
  },
  onKeepClip:(source,item)=>{
    if(!keepGoalClip(source,item))return false;
    syncSources({skipGoalReviewRefresh:true});
    return true;
  },
  onRejectClip:(source,item)=>{
    if(!rejectGoalClip(source,item))return false;
    syncSources({skipGoalReviewRefresh:true});
    return true;
  },
  onClipEdit:(source,item)=>{
    // A retained goal's trim/zoom is edited directly in the goal editor.
    // Update the same clip used in MP4 export without rerendering the goal
    // editor or pausing its Safari video decoder.
    if(item.videoDecision==='kept' && keepGoalClip(source,item)){
      refreshComment();
    }
  }
});
const ssNames=initAnalysisNames(state,{onChange:()=>{
 goalReview.refresh();
 const notice=$('ssExternalScoreNotice');
 if(notice)notice.hidden=state.ssNameContext?.snapshot?.officialFormat!=='1team';
}});
const analysisTestMode=document.body.dataset.ssAnalysis==='staging';
if($('ssProductionLink'))$('ssProductionLink').hidden=true;
const inlineSection=$('ssInlinePreview')?.closest('section');
if(inlineSection)inlineSection.hidden=false;
if($('ssInlineHeading'))$('ssInlineHeading').textContent=analysisTestMode?'⚽ SS登録（TEST）':'⚽ SS登録';
if(analysisTestMode){
// Read-only in-place SS preflight. No credential prompt, navigation or writes.
// Batch mutation will only be enabled after the official fixture/duplicate
// verification flow is integrated into this page.
// The visible history action reuses the existing read-only Worker/official SS audit.
// Never start or resume a batch from this control.
let ssProgressActive=false;
async function followSSRegistration(initial,{continueSecond=null,verifyInputs=()=>{}}={}){
 if(ssProgressActive)throw Error('登録結果を確認中です');
 ssProgressActive=true;
 const status=$('ssInlineStatus'),inspectButton=$('ssInlineInspect');
 const eventId=initial.event_id;
 const verifyCurrent=()=>{
  if(state.ssNameContext?.snapshot?.eventId!==eventId)throw Error('TESTイベントが変更されました');
  verifyInputs();
 };
 document.getElementById('ssInlineDecision')?.remove();
 document.getElementById('ssInlineDebug')?.remove();
 if(inspectButton)inspectButton.disabled=true;
 try{
  const {followInlineRegistration}=await import('./sposched-inline-progress.mjs');
  return await followInlineRegistration({initial,
   inspect:id=>ssNames.inspectBatch(id),refreshOfficial:id=>ssNames.refreshOfficial(id),verifyCurrent,continueSecond,
   onStatus:message=>{status.textContent=message;},
   onComplete:(job,official)=>{
    status.style.whiteSpace='pre-wrap';
    status.textContent='TESTへの登録が完了しました（4試合）\n'+official.matches.map(m=>
     '第'+m.seq+'試合：'+m.leftTeam+' '+m.leftScore+'–'+m.rightScore+' '+m.rightTeam+' ✓').join('\n');
    if($('ssInlineMatches'))$('ssInlineMatches').hidden=true;
    const detail=document.createElement('details');detail.id='ssInlineDebug';
    const summary=document.createElement('summary');summary.textContent='照合の詳細';
    const text=document.createElement('pre');text.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';
    text.textContent=JSON.stringify({job:job.request_id,event:job.event_id,completed:job.completed,total:job.total,
     fixtures:job.fixture_ids,receipts:job.goal_receipts,official:official.matches},null,2);
    detail.append(summary,text);status.after(detail);
   },
   onDecision:async(job,official)=>{
    const {decisionPlan,sendDrawDecisionOnce}=await import('./sposched-inline-decision.mjs');
    const d=job.decision;
    status.textContent='第'+d.seq+'試合は '+d.left_score+'–'+d.right_score+' です。結果を選んでください';
    const controls=document.createElement('div');controls.id='ssInlineDecision';
    const feedback=document.createElement('p');feedback.setAttribute('role','status');
    for(const winner of d.choices||[]){
     decisionPlan(job,official,winner);
     const decide=document.createElement('button');decide.type='button';decide.className='whisper-run';
     decide.textContent=winner==='draw'?'第'+d.seq+'試合を引き分けで確定':
      (winner==='left'?d.left_team:d.right_team)+'の勝ち';
     decide.addEventListener('click',async()=>{
      for(const b of controls.querySelectorAll('button'))b.disabled=true;
      try{
       const next=await sendDrawDecisionOnce({job,snapshot:official,winner,storage:localStorage,
        inspect:id=>ssNames.inspectBatch(id),refreshOfficial:id=>ssNames.refreshOfficial(id),
        send:plan=>ssNames.decideBatch(plan),verifyCurrent});
       await followSSRegistration(next,{continueSecond,verifyInputs});
      }catch(e){status.textContent=e.message||'結果が不明です。登録結果を確認してください';}
     });controls.append(decide);
    }
    controls.append(feedback);status.after(controls);
   }
  });
 }finally{ssProgressActive=false;if(inspectButton)inspectButton.disabled=false;}
}
$('ssInlineHistory')?.addEventListener('click',()=>$('ssInlineInspect')?.click());
$('ssInlineInspect')?.addEventListener('click',async()=>{
 const status=$('ssInlineStatus');
 if(ssProgressActive)return;
 try{
  const eventId=state.ssNameContext?.snapshot?.eventId;
  if(!eventId)throw Error('先にSSのTESTイベントを選択してください');
  status.textContent='登録結果を確認中…';
  const job=await ssNames.inspectBatch(eventId);
  if(!job){status.textContent='このイベントには登録履歴がありません';return;}
  await followSSRegistration(job);
 }catch(e){status.textContent=e.message||'登録結果を確認できません';}
});
$('ssInlinePreview')?.addEventListener('click',async()=>{
 if(!analysisTestMode)return;
 const button=$('ssInlinePreview'),status=$('ssInlineStatus'),summary=$('ssInlineSummary'),matches=$('ssInlineMatches');
 button.disabled=true;matches.hidden=true;matches.replaceChildren();
 try{
  const {confirmedGoalExport,createGoalDrafts}=await import('./goal-stats.mjs?v=source-matchup5');
  const {prepareGoalRows}=await import('./sposched-review-core.mjs');
  await ssNames.refresh(); // Reload official fixtures and revalidate saved identities first.
  const snapshot=state.ssNameContext?.snapshot;
  if(!snapshot)throw Error('最初の画面でSSイベントに接続してください。パスコードの再入力は不要です。');
  const knownJob=await ssNames.inspectBatch(snapshot.eventId);
  if(knownJob&&['running','needs_decision','completed'].includes(knownJob.status)&&
     [1,2,3,4].every(seq=>snapshot.matches.some(m=>Number(m.seq)===seq&&m.matchId===knownJob.fixture_ids?.[seq]))){
   await followSSRegistration(knownJob);return;
  }

  const goals=confirmedGoalExport(state.sources,window.localStorage);
  const unresolved=state.sources.flatMap(src=>createGoalDrafts(src,window.localStorage).items
   .filter(g=>g.status!=='excluded'&&g.status!=='confirmed').map(g=>({src,g})));
  if(unresolved.length){
   const fix=document.createElement('button');
   fix.type='button';fix.className='whisper-run';
   fix.textContent='未確定の'+unresolved.length+'件を確認する';
   fix.addEventListener('click',()=>{
    goalReview.refresh();
    const first=unresolved[0];
    const rows=[...document.querySelectorAll('#goalStatsList .goal-queue-row')];
    const target=rows.find(row=>row.dataset.goalKey?.endsWith('::'+first.g.id));
    if(target){target.click();document.getElementById('goalStatsPanel')?.scrollIntoView({behavior:'smooth',block:'start'});}
    else{document.getElementById('goalStatsPanel')?.scrollIntoView({behavior:'smooth',block:'start'});}
   });
   matches.append(fix);matches.hidden=false;
   throw Error('未確定のゴールが'+unresolved.length+'件あります。上のボタンから該当ゴールを開けます。');
  }
  if(!goals.goals.length)throw Error('SS登録対象の確定済みゴールがありません。');
  const rows=prepareGoalRows(goals,snapshot);
  const registrationFields=list=>JSON.stringify(list.map(r=>({include:r.include,seq:r.seq,team:r.team,
   scorer:r.scorer,assist:r.assist,assistMode:r.assistMode,guest:r.guest,updateGoalId:r.updateGoalId,
   fixtureIdentityChanged:r.fixtureIdentityChanged,goal:{id:r.goal?.id,manual:r.goal?.manual,source:r.goal?.source?.name}})));
  const initialInputs=registrationFields(rows);
  const verifyInputs=()=>{
   if(state.ssNameContext?.snapshot?.eventId!==snapshot.eventId)throw Error('TESTイベントが変更されました');
   const currentRows=prepareGoalRows(confirmedGoalExport(state.sources,window.localStorage),snapshot);
   if(registrationFields(currentRows)!==initialInputs)throw Error('登録内容が変わりました。処理状況を確認してください');
  };
  const continueSecond=async(job,fresh)=>{
   verifyInputs();
   const {prepareInlineContinuation}=await import('./sposched-inline-continuation.mjs');
   const {appendInlineOnce}=await import('./sposched-inline-progress.mjs');
   const plan=prepareInlineContinuation({snapshot:fresh,goals,workerJob:job});
   return appendInlineOnce({plan,storage:localStorage,send:payload=>ssNames.appendSecondRound(payload)});
  };

  const {projectFourMatchTournament}=await import('./sposched-inline-tournament.mjs');
  const {validateInlineBatchReadiness}=await import('./sposched-inline-batch-gate.mjs');
  // Show the actual registration inputs BEFORE any bracket validation. This
  // read-only list must remain visible when a scorer or matchup check fails.
  const detail=document.createElement('details');
  detail.open=false;
  const heading=document.createElement('summary');
  heading.textContent='登録内容の詳細';
  detail.append(heading);
  const meta=document.createElement('p');
  meta.textContent='SSイベントID：'+snapshot.eventId+' ／ ゴール：'+rows.length+'件';
  detail.append(meta);
  const formatPair=(a,b)=>a&&b?a+' vs '+b:'未確定';
  for(const [index,row] of rows.entries()){
   const goal=row.goal||goals.goals[index]||{};
   const fixture=snapshot.matches.find(m=>Number(m.seq)===Number(row.seq));
   const entry=document.createElement('div');
   entry.style.cssText='border-top:1px solid #508e83;padding:9px 0;white-space:pre-wrap;overflow-wrap:anywhere';
   const original=goal.rawScorer||goal.scorer||'未取得';
   const identity=goal.ssIdentity?.scorer;
   const videoPair=formatPair(goal.teamA,goal.teamB);
   const ssPair=fixture?formatPair(fixture.leftTeam,fixture.rightTeam):'該当なし';
   const {analysisFixtureAgrees}=await import('./sposched-analysis-identity.mjs');
   const {scorerRosterError}=await import('./sposched-inline-scorer-diagnostic.mjs');
   const issue=scorerRosterError(row,snapshot,index);
   const lines=[
    'ゴール'+(index+1)+' ／ 第'+(row.seq||'?')+'試合'+(row.include===false?'（除外）':''),
    '動画：'+String(goal.source?.name||'不明')+' ／ 時刻：'+String(goal.time??goal.timestamp??goal.start??'不明'),
    '得点者：'+(row.scorer||'未確定')+'（解析：'+original+'）',
    'アシスト：'+(row.assistMode==='none'?'なし':row.assist||'未確定'),
    '動画の対戦：'+videoPair+' ／ SSの対戦：'+ssPair,
    'SS試合ID：'+(fixture?.matchId||'未確定')+' ／ 状態：'+(fixture?.status||'不明'),
    '照合ID：'+(identity?.playerId||'未確定'),
    '判定：'+(issue||(!fixture?'SS試合なし':!analysisFixtureAgrees(goal,fixture)?'動画とSSの対戦カードに差異あり':'入力照合済み（登録可否は別途検証）'))
   ];
   entry.textContent=lines.join('\n');
   detail.append(entry);
  }
  matches.append(detail);
  matches.hidden=false;
  // The first round is independently verifiable even if the later
  // waiting knockout goals still require roster/fixture confirmation.
  if(!snapshot.matches.filter(m=>[1,2].includes(Number(m.seq))).every(m=>m.status==='finished'))try{
   const {inspectFirstRound}=await import('./sposched-inline-first-round.mjs');
   const firstRound=inspectFirstRound(snapshot,rows);
   const note=document.createElement('p');
   note.textContent='第1・第2試合：'+firstRound.firstRows.length+
    'ゴールの登録前チェック完了';
   matches.append(note);
  }catch(e){
   const note=document.createElement('p');
   note.textContent='第1・第2試合の確認：'+(e.message||String(e));
   matches.append(note);
  }
  let continuingExisting=false;
  // Existing staged jobs may only be continued after a passive Worker
  // inspection. Never auto-append or silently replay a submitted phase.
  try{
   const existing=await ssNames.inspectBatch(snapshot.eventId);
   if(existing?.layout_mode==='four-knockout-staged-v1'&&
      existing.status==='awaiting_second_round'){
    const {prepareInlineContinuation}=await import('./sposched-inline-continuation.mjs');
    prepareInlineContinuation({snapshot,goals,workerJob:existing});
    continuingExisting=true;
    const continueButton=document.createElement('button');
    continueButton.type='button';continueButton.className='whisper-run';
    continueButton.textContent='TEST登録を再開';
    continueButton.addEventListener('click',async()=>{
     continueButton.disabled=true;
     try{
      const {assertCurrentInlineEvent}=await import('./sposched-inline-event-guard.mjs');
      assertCurrentInlineEvent(snapshot,state.ssNameContext);
      verifyInputs();
      const current=await ssNames.inspectBatch(snapshot.eventId);
      if(current?.request_id!==existing.request_id||current?.status!=='awaiting_second_round'||
         current.cursor!==existing.cursor)
       throw Error('Workerの状態が変わりました。再取得してください');
      status.textContent='TEST後半登録を送信しています。再送しないでください';
      await followSSRegistration(current,{continueSecond,verifyInputs});
     }catch(e){
      status.textContent=e.message||String(e);
      // The request may have reached Worker. Never allow a blind retry.
     }
    });
    matches.append(continueButton);
   }
  }catch(e){
   // Do not present continuation controls without validated official data.
   const note=document.createElement('p');
   note.textContent='後半登録の確認：'+(e.message||String(e));
   matches.append(note);
  }
  // Later goals may be unresolved; this must not hide the semifinal UI.
  let bracket;
  let knockoutIssue='';
  try{bracket=projectFourMatchTournament(snapshot,rows);}
  catch(e){
   knockoutIssue=e.message||String(e);
   const {inferFirstRoundBracket}=await import('./sposched-inline-bracket.mjs');
   bracket={...inferFirstRoundBracket(snapshot,rows),knockout:null,complete:false};
  }
  // Stage-one admission is separate from the full four-match gate.
  // A previous or uncertain job must never be silently overwritten.
  if(!continuingExisting)try{
   const {inspectFirstRound}=await import('./sposched-inline-first-round.mjs');
   inspectFirstRound(snapshot,rows);
   const {buildInlineFirstRoundPlan}=await import('./sposched-inline-plan.mjs');
   buildInlineFirstRoundPlan({snapshot,rows,requestId:crypto.randomUUID()});
   const {decideInlineBatchAdmission}=await import('./sposched-inline-admission.mjs');
   const workerJob=await ssNames.inspectBatch(snapshot.eventId);
   let localJob;
   let storedJob;
   try{storedJob=localStorage.getItem('peakstamp:test:worker-batch:'+snapshot.eventId);}
   catch{throw Error('Safariの端末保存が利用できません。プライベートブラウズ・サイトデータの設定を確認してください');}
   try{
    // Legacy and current Worker helpers store a bare request UUID, not JSON.
    // Accept that exact format without clearing or rewriting the journal.
    const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
    localJob=storedJob?(uuid.test(storedJob)?{request_id:storedJob}:JSON.parse(storedJob)):null;
    if(localJob!==null&&(!localJob||typeof localJob!=='object'||
       typeof localJob.request_id!=='string'||!uuid.test(localJob.request_id)))
     throw Error('invalid local job');
   }
   catch{
    if(workerJob!==null)
     throw Error('端末の登録履歴が破損しています。Worker側に登録履歴があります。SS登録状況を確認してください');
    const recover=document.createElement('button');
    recover.type='button';recover.className='whisper-run';
    recover.textContent='端末の登録履歴を修復';
    recover.addEventListener('click',()=>{
     try{
      // Only clear this TEST event's malformed marker after the authoritative
      // Worker inspection returned no job. Never clear other event history.
      localStorage.removeItem('peakstamp:test:worker-batch:'+snapshot.eventId);
      status.textContent='端末の履歴を修復しました。「SS登録内容を確認」を押してください';
      recover.disabled=true;
     }catch(error){status.textContent='端末の保存領域を修復できません：'+(error.message||String(error));}
    });
    matches.append(recover);
    throw Error('端末の履歴が破損しています。Workerにジョブがないことを確認済みです。修復後に再確認してください');
   }
   // An old completed generation may only be replaced through the Worker
   // recreation gate. Never silently treat the old completed job as empty.
   if(workerJob?.status==='completed'&&
      workerJob.event_id===snapshot.eventId&&
      workerJob.request_id===localJob?.request_id&&
      [1,2,3,4].every(seq=>workerJob.fixture_ids?.[String(seq)]&&
       snapshot.matches.some(m=>Number(m.seq)===seq&&m.matchId&&
        m.matchId!==workerJob.fixture_ids[String(seq)]))){
    const recreate=document.createElement('button');
    recreate.type='button';recreate.className='whisper-run';
    recreate.textContent='新しい4試合に安全に登録（TEST）';
    const recreateFeedback=document.createElement('p');
    recreateFeedback.className='fine-print';
    recreateFeedback.setAttribute('role','alert');
    recreateFeedback.setAttribute('aria-live','assertive');
    recreateFeedback.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0';
    recreate.addEventListener('click',async()=>{
     recreate.disabled=true;
     recreateFeedback.textContent='安全確認中です…';
     const pendingKey='peakstamp:test:inline-recreate-pending:'+snapshot.eventId;
     try{
      if(localStorage.getItem(pendingKey))
       throw Error('前回の再作成送信を確認できていません。再送せず履歴を確認してください');
      const {assertCurrentInlineEvent}=await import('./sposched-inline-event-guard.mjs');
      assertCurrentInlineEvent(snapshot,state.ssNameContext);
      // The goal draft exporter can refresh non-registration metadata while
      // the preview is open. Recheck the actual first-round Worker operations
      // rather than comparing whole exported draft objects.
      const {prepareGoalRows:prepareCurrentRows}=await import('./sposched-review-core.mjs');
      const currentGoals=confirmedGoalExport(state.sources,window.localStorage);
      const currentRows=prepareCurrentRows(currentGoals,snapshot);
      const {buildInlineFirstRoundPlan:buildCurrentPlan}=await import('./sposched-inline-plan.mjs');
      const originalPlan=buildCurrentPlan({snapshot,rows,requestId:'00000000-0000-4000-8000-000000000001'}).plan;
      const updatedPlan=buildCurrentPlan({snapshot,rows:currentRows,requestId:'00000000-0000-4000-8000-000000000001'}).plan;
      if(JSON.stringify(originalPlan.operations)!==JSON.stringify(updatedPlan.operations))
       throw Error('準決勝の登録内容が変更されました。登録内容を再確認してください');
      const current=await ssNames.inspectBatch(snapshot.eventId);
      if(current?.request_id!==workerJob.request_id||current?.status!=='completed')
       throw Error('旧Workerジョブが変化しました。再確認してください');
      const fresh=await ssNames.refreshOfficial(snapshot.eventId);
      if(JSON.stringify(fresh.matches.map(m=>[m.seq,m.matchId,m.status,m.leftScore,m.rightScore,m.existingGoals?.length]))!==
         JSON.stringify(snapshot.matches.map(m=>[m.seq,m.matchId,m.status,m.leftScore,m.rightScore,m.existingGoals?.length])))
       throw Error('SSの試合状態が変化しました。登録内容を再確認してください');
      const {buildInlineFirstRoundPlan}=await import('./sposched-inline-plan.mjs');
      const requestId=crypto.randomUUID();
      const {plan}=buildInlineFirstRoundPlan({snapshot:fresh,rows,requestId});
      if(!window.confirm('SS TESTの新しい4試合に準決勝から登録します。旧ジョブは保存し、Workerが旧試合の削除と新試合の未登録状態を検証します。続けますか？')){
       recreate.disabled=false;return;
      }
      const payload={...plan,previous_request_id:workerJob.request_id,
       confirm_recreation:'TEST-ONLY RECREATE DELETED FIXTURES'};
      localStorage.setItem(pendingKey,JSON.stringify({request_id:requestId,previous_request_id:workerJob.request_id}));
      status.textContent='TESTの旧試合と新試合を照合しています。再送しないでください';
      recreateFeedback.textContent='Workerへ安全な再作成を送信しています。再送しないでください';
      const result=await ssNames.recreateBatch(payload);
      localStorage.setItem('peakstamp:test:worker-batch:'+snapshot.eventId,requestId);
      localStorage.removeItem(pendingKey);
      status.textContent='新しいTESTジョブを受け付けました（'+result.status+'）。「SS登録状況を確認」で進捗を確認してください';
      recreateFeedback.textContent=status.textContent;
      await followSSRegistration(result,{continueSecond,verifyInputs});
     }catch(error){
      status.textContent='再作成を停止：'+(error.message||String(error))+
       '。送信結果が不明な場合は再送せず履歴を確認してください';
      recreateFeedback.textContent=status.textContent;
     }
    });
    matches.append(recreate,recreateFeedback);
   }
   const admission=decideInlineBatchAdmission({eventId:snapshot.eventId,workerJob,localJob});
   if(!admission.allowed)throw Error(admission.reason);
   const startFirst=document.createElement('button');
   startFirst.type='button';startFirst.className='whisper-run';
   startFirst.textContent='TESTに4試合を登録';
   startFirst.addEventListener('click',async()=>{
    startFirst.disabled=true;
    try{
     const {assertCurrentInlineEvent}=await import('./sposched-inline-event-guard.mjs');
     assertCurrentInlineEvent(snapshot,state.ssNameContext);
     verifyInputs();
     const {buildInlineFirstRoundPlan}=await import('./sposched-inline-plan.mjs');
     const {startInlineBatchOnce}=await import('./sposched-inline-dispatch.mjs');
     const {plan}=buildInlineFirstRoundPlan({snapshot,rows,requestId:crypto.randomUUID()});
     status.textContent='TEST準決勝を送信中。再送しないでください';
     const result=await startInlineBatchOnce({plan,storage:localStorage,
      inspect:id=>ssNames.inspectBatch(id),send:payload=>ssNames.startBatch(payload),
      verifyCurrent:verifyInputs});
     await followSSRegistration(result,{continueSecond,verifyInputs});
    }catch(e){status.textContent=e.message||String(e);}
   });
   matches.append(startFirst);
  }catch(e){
   // Always show the intended action, but never enable an unsafe write.
   // A failed Worker inspection or corrupt local marker must not be bypassed.
   const blockedButton=document.createElement('button');
   blockedButton.type='button';
   blockedButton.className='whisper-run';
   blockedButton.textContent='TESTに4試合を登録';
   blockedButton.disabled=true;
   matches.append(blockedButton);
   const note=document.createElement('p');
   note.textContent='登録できません：'+(e.message||String(e));
   matches.append(note);
  }
  // Read-only preview: no job or write is created here.
  for(const fixture of snapshot.matches){
   const item=document.createElement('p');
   const round=bracket.firstRound.find(m=>m.seq===fixture.seq)||
    bracket.knockout?.find(m=>m.seq===fixture.seq);
   item.textContent='第'+fixture.seq+'試合：'+
    (round?.leftTeam||fixture.leftTeam||'?')+' vs '+
    (round?.rightTeam||fixture.rightTeam||'?')+
    (round?' ／ '+round.left+'−'+round.right:'');
   matches.append(item);
  }
  // Keep the mobile preview compact: the four scored rows above are the
  // single source of truth. Only show unresolved decisions separately.
  if(!bracket.ready){
   const note=document.createElement('p');
   note.textContent='第1・第2試合：引き分けの勝者を指定してください';
   matches.append(note);
  }else if(!bracket.complete){
   const note=document.createElement('p');
   note.textContent='第3・第4試合：引き分けの勝者を指定してください';
   matches.append(note);
  }
  matches.hidden=false;
  summary.textContent='SS：'+(snapshot.eventName||'選択中イベント')+' ／ '+rows.length+'ゴール';
  status.textContent=continuingExisting?'準決勝は登録済みです。「TEST登録を再開」で後半2試合を登録します':
   '登録前の確認画面です。';
 }catch(error){status.textContent=error.message||String(error)}
 finally{button.disabled=false}
});

}else{
 const {installProductionInline}=await import('./sposched-production-inline.mjs?v=official-guest1');
 installProductionInline({state,ssNames,goalReview});
}

const calloutPilot=initGeminiCalloutPilot(state,{refreshGeminiPrimary,
  onResultsChange:()=>{
    goalReview.refresh();
    if(youtubeMode||state.sources.some(hasHighlightResults))drawResults();
    else{
      $('resultsPanel').hidden=true;
      $('standardReviewArea').hidden=true;
    }
  }});

const settingsNavigation=initSettingsNavigation({
 onOpen:()=>{
  // Keep sources (File objects, object URLs and analysis results) untouched.
  // Only pause decoders while a secondary settings iframe is visible.
  closeInlinePreview();
  goalReview.pausePlayback();
  sceneReplayMedia.dispose();
  $('preview').pause();
 },
 onClose:page=>{
  // Deleted goal metadata may have changed localStorage inside same-origin
  // iframe; reload the goal review without reselecting files or reanalysing.
  if(page==='reset-goals.html')goalReview.refresh();
 }
});


if(youtubeMode){
 import('./youtube-organizer.mjs?v=focus1').then(({mountOrganizer})=>{youtubeOrganizer=mountOrganizer({state,syncSources,ssNames,analysisCompleted,workflow});}).catch(error=>{
  const notice=document.createElement('p');
  notice.textContent='YouTube画面を開けませんでした。'+error.message;
  document.body.prepend(notice);
 });
}

if (youtubeMode) $('resumePanel').hidden = true;
else resume=initResume(state,workflow,files=>chooseFiles(files,false,true));
