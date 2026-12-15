export const actions = new Set(('OPEN FILES_SELECTED AI_CLICK AI_BATCH_CLICK BATCH_COMPLETE BATCH_ERRORS BATCH_CANCEL KEEP REJECT SS_PREVIEW_CLICK SS_INSPECT_CLICK EXPORT_START EXPORT_OK EXPORT_ERROR EXPORT_CANCEL JS_ERROR MANUAL_TEST').split(' '));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function validEvent(r){
 return r && Object.keys(r).length===5 && [r.id,r.device,r.session].every(v=>typeof v==='string' && uuid.test(v)) &&
   Number.isSafeInteger(r.at) && r.at>0 && r.at<1e13 && actions.has(r.action);
}
