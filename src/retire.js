// One-way migration. Old paper comparisons are never loaded into the
// current tracker, daily strategy results, score checks or charts.
;(() => {
  'use strict';
  const key='moonshot.strategies.v1';
  async function move(store,backup){
    const raw=store.getItem(key);
    if(raw===null||typeof backup!=='function')return 0;
    const old=JSON.parse(raw);
    if(!Array.isArray(old)||!old.length)return 0;
    const result=await backup(raw);
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
    const digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
    if(result?.count!==old.length||result.digest!==digest||store.getItem(key)!==raw)
      throw new Error('The archive did not match the saved comparison.');
    store.removeItem(key);
    if(store.getItem(key)!==null)throw new Error('The active copy could not be removed.');
    return old.length;
  }
  globalThis.MoonRetire=Object.freeze({move});
})();
