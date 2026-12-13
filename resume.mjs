const day = 86400000;
export function initResume(state, workflow, restore) {
  const get = id => document.getElementById(id);
  const keep = get('keepVideos'), start = get('resumeWork'), clear = get('forgetVideos');
  const status = get('resumeStatus');
  if (!keep) return;
  keep.checked = false;
  let db, previous = [], active, timer, queue = Promise.resolve();
  function run(work) {
    queue = queue.then(work).catch(() => {
      status.textContent = '端末保存を利用できません。空き容量を確認し、必要なら元動画を選び直してください。';
      keep.checked = false;
      active = null;
      previous = [];
    });
  }
  async function transaction(work) {
    if (!db) db = await new Promise((resolve,reject) => {
      const req = indexedDB.open('peakstamp-resume:' + location.pathname.replace(/index\.html$/, ''), 1);
      req.onupgradeneeded = () => req.result.createObjectStore('session');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return new Promise((resolve,reject) => {
      const tx = db.transaction('session','readwrite');
      const store = tx.objectStore('session');
      const req = store.get('meta');
      let result;
      req.onsuccess = () => {
        try { result = work(store, req.result); }
        catch { tx.abort(); }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
    });
  }
  function display(meta) {
    clearTimeout(timer);
    clear.hidden = !meta;
    start.hidden = !meta || !!state.sources.length;
    status.textContent = meta ? meta.count + '本を保存済み（' +
      new Date(meta.until).toLocaleString('ja-JP') + 'まで）' : '';
    if (meta) timer = setTimeout(() => inspect(false), Math.max(1, meta.until-Date.now()));
  }
  function inspect(open) {
    run(async () => {
      const data = await transaction((store, meta) => {
        if (!meta || meta.until <= Date.now()) {
          store.clear();
          return null;
        }
        return {meta, request:open && store.get('videos')};
      });
      display(data?.meta);
      if (!open || !data || state.sources.length || state.working || state.exporting || state.geminiProcessing) return;
      const files = data.request.result.map(({blob,name,lastModified}) =>
        new File([blob],name,{type:blob.type,lastModified}));
      restore(files);
      previous = files;
      active = data.meta.id;
      keep.checked = true;
      workflow.setStage(data.meta.stage,{scroll:false});
    });
  }
  function remove() {
    active = null;
    previous = [];
    run(async () => {
      await transaction(store => store.clear());
      display(null);
    });
  }
  function sync() {
    const files = state.sources.map(src => src.file);
    start.hidden = clear.hidden || !!files.length;
    if (!keep.checked || files.length === previous.length && files.every((f,i)=>f===previous[i])) return;
    if (!files.length) return remove();
    if (!files.every(file => file instanceof File)) return;
    previous = files;
    const id = active = crypto.randomUUID();
    const meta = {id, count:files.length, until:Date.now()+day, stage:workflow.current()};
    run(async () => {
      status.textContent = '動画を端末に保存中…';
      await transaction(store => {
        store.put(files.map(blob => ({blob,name:blob.name,lastModified:blob.lastModified})), 'videos');
        store.put(meta,'meta');
      });
      display(meta);
    });
  }
  function stage(stage) {
    const id = active;
    if (id) run(() => transaction((store, meta) => {
      if (meta?.id === id) store.put({...meta,stage},'meta');
    }));
  }
  start.onclick = () => inspect(true);
  clear.onclick = () => { keep.checked = false; remove(); };
  keep.onchange = () => keep.checked ? sync() : remove();
  inspect(false);
  return {sync,stage};
}
