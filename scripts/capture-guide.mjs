// Isolated mobile presentation regression. All requests are fulfilled locally;
// VP8/WebM avoids proprietary H.264 decoder differences in CI Chromium.
// test hooks are appended to the served module only, never shipped in the app.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const folder=await mkdtemp(path.join(tmpdir(),'peakstamp-guide-'));
const fixture=path.join(folder,'第1試合.webm');
await promisify(execFile)('ffmpeg',['-v','error','-f','lavfi','-i','color=c=0x205840:s=640x360:d=20,drawbox=x=24:y=24:w=592:h=312:color=white@0.7:t=2,drawbox=x=319:y=24:w=2:h=312:color=white@0.7:t=fill,drawbox=x=24:y=110:w=75:h=140:color=white@0.7:t=2,drawbox=x=541:y=110:w=75:h=140:color=white@0.7:t=2','-c:v','libvpx','-pix_fmt','yuv420p','-y',fixture]);
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
try{
 for(const viewport of [{width:390,height:760}]){
  const page=await browser.newPage({viewport,isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   assert.equal(u.host,'peakstamp.local','no external service calls permitted');
   const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
   if(file==='fixture.webm')return route.fulfill({body:await readFile(fixture),contentType:'video/webm'});
   try{
    const asset=new URL('../'+file,import.meta.url);
    if(file.endsWith('.png'))return route.fulfill({path:asset.pathname,contentType:'image/png'});
    let body=await readFile(asset,'utf8');
    if(file==='app.mjs')body+='\nwindow.__uiTest={state,syncSources,goalReview,workflow,coaching};';
    await route.fulfill({body,contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'text/javascript'});
   }catch{return route.fulfill({status:404,body:'Not found'})}
  });
  await page.goto('https://peakstamp.local/');
  await page.waitForFunction(()=>window.__uiTest);
  assert.equal(await page.locator('#firstRunOverlay').isVisible(),false);
  await page.locator('#choosePanel').screenshot({path:'assets/guide/01-select.png'});
  await page.setInputFiles('#fileInput',fixture);
  await page.getByRole('button',{name:'タイムスタンプをつける',exact:true}).click();
  await page.locator('#acceptHighlight:enabled').waitFor();
  await page.locator('#preview').evaluate(async video=>{
   video.currentTime=12;
   if(video.seeking)await new Promise(resolve=>video.addEventListener('seeked',resolve,{once:true}));
  });
  await page.locator('#acceptHighlight').click();
  assert.equal(await page.locator('#acceptHighlightStatus').textContent(),'採用しました');
  await page.locator('#choosePanel').screenshot({path:'assets/guide/07-timestamp.png'});
  await page.locator('#geminiPrimaryPanel').screenshot({path:'assets/guide/02-analyze.png'});
  await page.evaluate(async()=>{
   const {state,syncSources,workflow}=window.__uiTest;
   const blob=await(await fetch('/fixture.webm')).blob();
   const file=new File([blob],'第1試合.webm',{type:'video/webm',lastModified:1});
   const source={id:'fixture',file,objectUrl:URL.createObjectURL(file),duration:20,matchNumber:1,
    bins:Array.from({length:80},()=>({rms:.1,peak:.2})),
    candidates:[{id:'highlight',sourceId:'fixture',time:4,peakSeconds:8,manualEnd:12,db:-20,title:'ナイシュー',quote:'ナイシュー',origin:'gemini'}]};
   localStorage.setItem('peakstamp_callout_pilot_v2:第1試合.webm::'+file.size+'::1::whole',JSON.stringify({utterances:[
    {kind:'match_start',time_seconds:0,match_label:'1 vs 2'},
    {kind:'goal_call',time_seconds:15,scorer:'選手A',assist:'選手B',quote:'選手A ゴール'}]}));
   state.sources=[source];syncSources();workflow.setStage('edit',{scroll:false});
  });
  await page.evaluate(()=>{
   window.__goalFrames=0;
   const v=document.querySelector('#goalStatsPreview');
   const tick=()=>{window.__goalFrames++;v.requestVideoFrameCallback(tick)};
   v.requestVideoFrameCallback(tick);
  });
  await page.click('.goal-scene-replay');
  await page.waitForFunction(()=>{const v=document.querySelector('#goalStatsPreview');return !v.paused && v.currentTime>10.5 && v.readyState>=2 && window.__goalFrames>=2;});
  await page.click('#goalStatsViewer .scene-pause-button');
  assert.equal(await page.locator('#goalStatsPreview').evaluate(v=>v.paused),true);
  await page.evaluate(()=>{window.__goalFrames=0});
  await page.click('.goal-scene-replay');
  await page.waitForFunction(()=>{const v=document.querySelector('#goalStatsPreview');return !v.paused && v.currentTime>10.5 && window.__goalFrames>=2;});
  const goalHeight=await page.evaluate(()=>{
   const a=document.querySelector('#goalStatsViewer').getBoundingClientRect();
   const b=document.querySelector('.goal-review-video-actions').getBoundingClientRect();
   return b.bottom-a.top;
  });
  assert.ok(goalHeight<=viewport.height-24,`goal controls ${goalHeight}px must fit ${viewport.height}px`);
  assert.equal(await page.locator('.goal-native-playback').isVisible(),false);
  assert.equal(await page.locator('#goalStatsViewer .range-legend').isVisible(),false);
  assert.equal(await page.locator('#goalStatsViewer .range-inputs').isVisible(),false);
  assert.equal(await page.locator('#goalStatsViewer .range-current').isVisible(),true);
  assert.ok(await page.locator('#goalStatsViewer .range-track').isVisible());
  await page.locator('#goalStatsViewer .scene-pause-button').click();
  await page.locator('#goalStatsPanel').screenshot({path:'assets/guide/03-goals.png'});
  await page.locator('#goalStatsViewer .exact-times summary').click();
  await page.locator('#goalStatsViewer .range-time').first().fill('00:03.0');
  await page.locator('#goalStatsViewer .range-time').first().press('Tab');
  assert.equal(await page.locator('#goalStatsViewer .range-time').first().inputValue(),'00:03.0');
  await page.locator('#goalStatsViewer .exact-times summary').click();
  await page.click('.goal-review-confirm');
  await page.evaluate(()=>{
   const source=window.__uiTest.state.sources[0];
   source.candidates.push({id:'next-highlight',sourceId:source.id,time:1,peakSeconds:2,manualEnd:4,title:'シュート'});
  });
  await page.click('.goal-review-video-keep');
  await page.waitForFunction(()=>document.querySelector('.highlight-entry.preview-active video')?.readyState>=2);
  const highlightHeight=await page.locator('.highlight-entry.preview-active').evaluate(e=>e.getBoundingClientRect().height);
  assert.ok(highlightHeight<=viewport.height-24,`highlight controls ${highlightHeight}px must fit ${viewport.height}px`);
  await page.locator('.highlight-entry.preview-active').screenshot({path:'assets/guide/04-highlights.png'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no horizontal overflow');
  const ssRegistration=page.locator('section[aria-label="SS登録確認"]');
  await ssRegistration.getByRole('button',{name:'ゴールをSSに登録',exact:true}).waitFor();
  await ssRegistration.screenshot({path:'assets/guide/05-sposched.png'});
  await page.locator('.highlight-entry.preview-active .review-keep').click();
  await page.locator('#journeyDialogPrimary').click();
  const exportButton=page.locator('#montageExport');
  await exportButton.waitFor();
  await exportButton.evaluate(button=>button.scrollIntoView({block:'end',behavior:'instant'}));
  await page.screenshot({path:'assets/guide/06-export.png'});

  await Promise.all([
   page.waitForURL('**/guide.html'),
   page.locator('a.header-help').evaluate(link=>{link.target='_self';link.click()}),
  ]);
  const images=page.locator('main figure img');
  assert.equal(await images.count(),7);
  for(const image of await images.all()){
   await image.scrollIntoViewIfNeeded();
   assert.ok(await image.evaluate(async element=>{await element.decode();return element.naturalWidth>0}));
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'guide fits mobile viewport');
  assert.deepEqual(errors,[]);
  console.log(`PASS ${viewport.width}x${viewport.height}: goals ${Math.round(goalHeight)}px, highlights ${Math.round(highlightHeight)}px; trim, confirm and review-again`);
  await page.close();
 }
}finally{await browser.close();await rm(folder,{recursive:true,force:true})}
