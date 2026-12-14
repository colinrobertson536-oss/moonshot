// The fixed address is also allowlisted by desktop/odds-bridge.cjs and CSP.
(() => {
  'use strict';
  const url = 'https://moonshot-rooms-536.elephantfoot123.chatgpt.site/room';
  const valid = code => typeof code === 'string' && /^MS2-[a-f0-9]{32}$/.test(code);
  const owner = value => typeof value === 'string' && /^ADM-[a-f0-9]{32}$/.test(value);
  async function send(payload) {
    let response;
    try {
      if (typeof globalThis.moonRoom === 'function') response=await globalThis.moonRoom(payload);
      else {
        const result=await fetch(url,{
          method:'POST',body:JSON.stringify(payload),signal:AbortSignal.timeout(45000),
          headers:{'Content-Type':'text/plain;charset=UTF-8'},credentials:'omit',
          redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'
        });
        response=await result.json();
      }
      if(!response || typeof response!=='object')throw new Error();
    } catch { throw new Error('Unable to reach Moonshot rooms. Check your connection and try again.'); }
    if(response.error)throw new Error(String(response.error).slice(0,200));
    return response;
  }
  async function create(key,leagues,regions) {
    const info=await send(key?{action:'create',apiKey:key,leagues,regions}:{action:'demo'});
    if(!valid(info.code)||!Number.isSafeInteger(info.expires)|| (key&&!owner(info.admin)))
      throw new Error('Could not confirm the room. Try again.');
    return {code:info.code,admin:info.admin,expires:info.expires,remaining:info.remaining};
  }
  async function read(code) {
    if(!valid(code))throw new Error('Paste your complete MS2 invite code.');
    const data=await send({action:'read',code});
    const board=RoomCodec.snapshot(data.events,data.kind,data.updatedAt);
    if(!Number.isSafeInteger(data.expires)||data.expires<Date.now()||!Number.isSafeInteger(data.next)||
       (board.kind==='Live'&&(!Number.isSafeInteger(data.remaining)||!Number.isSafeInteger(data.cost))))
      throw new Error('Room expired or invalid. Check your clock and invite.');
    return {...board,code,expires:data.expires,next:data.next,remaining:board.kind==='Live'?data.remaining:null,cost:board.kind==='Live'?data.cost:0,
      warnings:Array.isArray(data.warnings)?data.warnings.map(String):[]};
  }
  async function revoke(code,admin) {
    if(!valid(code)||!owner(admin))throw new Error('Enter both the MS2 invite and the private ADM code.');
    if(!(await send({action:'revoke',code,admin})).closed)throw new Error('Could not close the room.');
  }
  globalThis.MoonHosted=Object.freeze({valid,create,read,revoke});
})();
