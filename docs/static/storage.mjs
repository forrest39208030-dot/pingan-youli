import {dispatch} from './state.mjs';

// Data is local to this origin and project path. The two panes use the same
// transaction queue. We never upload camera data or addresses.
const key = 'pingan-youli.v1:' + new URL('.', document.baseURI).pathname;
let connection;
function database() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const req = indexedDB.open(key, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('records');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); connection = null; };
        resolve(db);
      };
    });
  }
  return connection;
}
function initial(store, date) {
  // Preload a fictional family as a shortcut. No permissions are requested.
  dispatch(store, 'family/login', {}, date);
  const {code} = dispatch(store, 'family/code', {}, date);
  dispatch(store, 'elder/bind', {code, consent:true}, date);
  dispatch(store, 'elder/settings', {remind:'08:30'}, date);
}
function apply(store, path, payload, headers) {
  const now = new Date();
  if (!store.main) initial(store, now);
  const result = dispatch(store,path,payload,now,{
    scene:headers?.['X-Pingan-Scene'],sceneId:headers?.['X-Pingan-Scene-Id']
  });
  if (path === 'demo/reset' && payload.sample) {
    initial(store, now);
    return dispatch(store,'demo/state',{},now);
  }
  return result;
}
async function local(path,payload,headers) {
  const run = () => {
    let raw;
    try { raw = localStorage.getItem(key); }
    catch { throw Error('无法使用浏览器存储，请允许本站保存本地数据后刷新。'); }
    const store = raw ? JSON.parse(raw) : {};
    const output = apply(store,path,payload,headers);
    const next = JSON.stringify(store);
    if(next !== raw) {
      try { localStorage.setItem(key,next); }
      catch { throw Error('本地存储空间不足，请清理演示记录后重试。'); }
    }
    return output;
  };
  return navigator.locks ? navigator.locks.request(key,run) : run();
}
export async function request(path, options={}) {
  const payload = options.body ? JSON.parse(options.body) : {};
  let db;
  try { db = await database(); }
  catch { return local(path,payload,options.headers); }
  return new Promise((resolve,reject)=>{
    const tx = db.transaction('records','readwrite');
    const table = tx.objectStore('records');
    const read = table.get('family');
    let output, error;
    read.onsuccess = () => {
      try {
        const store = read.result ?? {};
        const before = store.revision;
        output = apply(store,path,payload,options.headers);
        if (!read.result || path !== 'revision' || before !== store.revision) table.put(store,'family');
      } catch (e) {error=e;tx.abort();}
    };
    tx.oncomplete = () => resolve(output);
    tx.onabort = () => reject(error || Error('记录未保存，请检查浏览器存储空间。'));
  });
}
