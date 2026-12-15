export const actions = new Set(('OPEN FILES_SELECTED AI_CLICK AI_BATCH_CLICK BATCH_COMPLETE BATCH_ERRORS BATCH_CANCEL KEEP REJECT SS_PREVIEW_CLICK SS_INSPECT_CLICK EXPORT_START EXPORT_OK EXPORT_ERROR EXPORT_CANCEL JS_ERROR MANUAL_TEST AI_START AI_OK AI_ERROR BATCH_START VIDEO_ANALYZED EXPORT_PROGRESS EXPORT_INCOMPLETE AI_INCOMPLETE GOAL_SAVE_ERROR GOAL_TIME_EDIT GOAL_SCORER_EDIT GOAL_ASSIST_EDIT GOAL_EDIT GOAL_ADD GOAL_KEEP GOAL_REJECT SS_FOLLOW SS_VERIFIED SS_UNCONFIRMED ONLINE OFFLINE AI_CACHE_REUSED AI_SKIPPED AI_BUSY AI_BLOCKED AI_REANALYSIS BUG_REPORT').split(' '));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function validEvent(r){
 return r && (Object.keys(r).length===5 || (Object.keys(r).length===6 && validDetails(r.details))) && [r.id,r.device,r.session].every(v=>typeof v==='string' && uuid.test(v)) &&
   Number.isSafeInteger(r.at) && r.at>0 && r.at<1e13 && actions.has(r.action);
}

function validDetails(d){
 const enums={
  screen:['analysis','edit','export','other'],
  os:['iOS','Android','Windows','macOS','Other'],
  browser:['Safari','Chrome','Firefox','Edge','Other'],
  error:['AbortError','NetworkError','QuotaExceededError','NotSupportedError','NotReadableError','TimeoutError','Other']
 };
 const limits={osMajor:999,browserMajor:999,count:100000,mb:1000000,seconds:1000000,ms:86400000,percent:100};
 return d && typeof d==='object' && !Array.isArray(d) && typeof d.online==='boolean' &&
  Object.keys(d).every(k=>{
   if(k==='online')return true;
   if(k==='release')return typeof d[k]==='string' && /^(unknown|[0-9a-f]{12})$/.test(d[k]);
   if(Object.prototype.hasOwnProperty.call(enums,k))return enums[k].includes(d[k]);
   return Object.prototype.hasOwnProperty.call(limits,k) && Number.isInteger(d[k]) && d[k]>=0 && d[k]<=limits[k];
  });
}
