import '../src/odds.js';
import '../src/room-codec.js';
// All room credentials travel in POST bodies. The API key is only decrypted
// when a guest successfully reserves a fresh batch of moneylines.
const enc = new TextEncoder(), dec = new TextDecoder();
const minute=60000, lifetime=7*24*60*minute, budget=100;
const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const random = n => crypto.getRandomValues(new Uint8Array(n));
const hash = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))));
async function key(env,code) {
  const secret=await crypto.subtle.importKey('raw',enc.encode(env.ROOM_SECRET),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode(code),info:enc.encode('moonshot/hosted/v2')},secret,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(env,code,value) {
  const iv=random(12);
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},await key(env,code),enc.encode(value));
  return {iv:[...iv],data:[...new Uint8Array(encrypted)]};
}
async function openKey(env,code,box) {
  return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(box.iv)},await key(env,code),new Uint8Array(box.data)));
}
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"};
const reply=(data,status=200)=>Response.json(data,{status,headers});
const fail=(error,status=400)=>reply({error},status);
const missing=()=>fail('Invalid, expired or closed invite. Check the full code with your host.',403);
// Keep objects sorted by expiry day. Never use the invitation itself as a key.
const locator=async code=>'v3/'+code.slice(4,8)+'/'+await hash('locator/'+code);
const day=ms=>Math.floor(ms/86400000).toString(16).padStart(4,'0');
async function sweep(bucket,now){
  const {objects}=await bucket.list({prefix:'v3/',limit:32});
  const expired=objects.map(x=>x.key).filter(k=>k.slice(3,7)<day(now));
  if(expired.length)await bucket.delete(expired);
}
const validList=(arr,max,match)=>Array.isArray(arr)&&arr.length>0&&arr.length<=max&&new Set(arr).size===arr.length&&arr.every(x=>typeof x==='string'&&match.test(x));
const demoCode=async (env,expiry)=>'MS2-'+expiry+(await hash('demo/'+env.ROOM_SECRET+'/'+expiry)).slice(0,24);
async function createRoom(env,{apiKey,leagues,regions}) {
  if(typeof apiKey!=='string'||!/^[a-zA-Z0-9_-]{12,160}$/.test(apiKey)||
    !validList(leagues,8,/^[a-z0-9_]{1,120}$/i)||!validList(regions,2,/^(us2?|uk|au|ca|eu|de|fi|fr|se)$/))
    return fail('Enter a provider key and select 1 to 8 active leagues for the room.');
  let catalog;
  try { catalog=await MoonOdds.catalog(apiKey); }
  catch { return fail('Could not verify the provider account. Check your key and try again.',403); }
  if(!leagues.every(k=>catalog.some(l=>l.key===k)))return fail('Reload your active leagues and check the selection.');
  const expires=Date.now()+lifetime;
  const code='MS2-'+day(expires)+hex(random(14)),admin='ADM-'+hex(random(16));
  const room={expires,owner:await hash('admin/'+admin),box:await seal(env,code,apiKey),
    leagues,regions,remaining:budget,next:0};
  const stored=await env.BUCKET.put(await locator(code),JSON.stringify(room),{onlyIf:{etagDoesNotMatch:'*'}});
  if(!stored)return fail('Could not open this room. Try again.',409);
  return reply({code,admin,expires,remaining:budget});
}
async function accessRoom(env,{action,code,admin}){
  if(typeof code!=='string'||!/^MS2-[a-f0-9]{32}$/.test(code))return missing();
  const expiry=code.slice(4,12);
  const now=Date.now();
  if(action==='read' && parseInt(expiry,16)*1000>now && code===await demoCode(env,expiry)){
    return reply({...RoomCodec.snapshot(MoonOdds.demo(),'Demo',now),expires:parseInt(expiry,16)*1000,remaining:null,next:now,warnings:[]});
  }
  const id=await locator(code);
  const obj=await env.BUCKET.get(id);
  if(!obj)return missing();
  const room=await obj.json();
  if(room.expires<=now){await env.BUCKET.delete(id);return missing();}
  if(action==='revoke'){
    if(typeof admin!=='string'||await hash('admin/'+admin)!==room.owner)return missing();
    await env.BUCKET.delete(id);
    return reply({closed:true});
  }
  const cost=room.leagues.length*room.regions.length;
  const output=()=>reply({...room.board,expires:room.expires,remaining:room.remaining,next:room.next,cost});
  if(room.next>now){
    if(room.busy)return fail('Someone is already refreshing. Try again in a moment.',409);
    if(room.board)return output();
    return fail('No new lines available yet. Try again after the five-minute cooldown.',429);
  }
  if(room.remaining<cost)return fail('This room has used its refresh allowance. Ask your host for a new room.',429);
  // Claim the whole refresh before making any billable requests, even if they fail.
  room.remaining-=cost;room.next=now+5*minute;room.busy=true;delete room.board;
  const write=etag=>env.BUCKET.put(id,JSON.stringify(room),{onlyIf:{etagMatches:etag}});
  const reservation=await write(obj.etag);
  if(!reservation)return fail('The room changed. Try again in a moment.',409);
  let failure;
  try{
    const result=await MoonOdds.live(await openKey(env,code,room.box),room.leagues,room.regions);
    if(!result.events.length)failure='No upcoming moneylines found. Check back in five minutes.';
    else {
      room.board={...RoomCodec.snapshot(result.events,'Live',Date.now()),warnings:result.warnings.length?['Some leagues did not return prices.']:[]};
      if(enc.encode(JSON.stringify(room.board)).length>4000000){delete room.board;failure='Too many games. Open a room with fewer leagues.';}
    }
  }catch{failure='Could not refresh the selected leagues. Check the provider account or try again in five minutes.';}
  room.busy=false;
  if(room.expires<=Date.now()){await env.BUCKET.delete(id);return missing();}
  if(!await write(reservation.etag))return missing();
  if(failure)return fail(failure,503);
  return output();
}
const home=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Moonshot · Group rooms</title>
<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(ellipse at top right,#21312d,transparent 57%),#101214;color:#f6f7f8;font:16px/1.65 system-ui}main{padding:36px;width:min(100%,650px)}b,a{color:#c4f770}b{letter-spacing:2px;text-transform:uppercase;font-size:13px}h1{font-size:clamp(38px,6vw,68px);line-height:1.04;letter-spacing:-.055em;margin:18px 0}p{color:#c4c8ca}a{display:inline-block;margin:15px 0;text-decoration:none;padding:12px 18px;background:#c4f770;color:#142015;border-radius:10px;font-weight:650}small{display:block;color:#a5aeb4;margin-top:18px}</style>
<main><b>Moonshot &nbsp; / &nbsp; Group rooms</b><h1>Bring your invite.</h1><p>Open Moonshot, choose <strong>Group room</strong> and paste your private code. Your group can refresh pregame moneylines even when the host is offline.</p><a href="https://github.com/colinrobertson536-oss/moonshot/releases/latest">Download Moonshot</a><small>Keep your code private. Live invites last seven days and share a capped allowance. Your screenshot and paper tickets stay on your device. Odds can change and no outcome is guaranteed.</small></main></html>`;
export default {
  async fetch(request,env,ctx) {
    const path=new URL(request.url).pathname;
    if(path==='/' && request.method==='GET')return new Response(home,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
    if(path!=='/room')return fail('Not found.',404);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='POST')return fail('Use the Moonshot app.',405);
    if(!env.ROOM_SECRET||!env.BUCKET)return fail('The room service needs configuration.',503);
    if(ctx?.waitUntil)ctx.waitUntil(sweep(env.BUCKET,Date.now()).catch(()=>{}));
    try {
      if(Number(request.headers.get('content-length'))>4096 || !request.body)return fail('Invalid room request.');
      let raw='', bytes=0;
      for await(const chunk of request.body){bytes+=chunk.length;if(bytes>4096)return fail('Request too large.');raw+=dec.decode(chunk);}
      let data;
      try{data=JSON.parse(raw);}catch{return fail('Invalid room request.');}
      if(data?.action==='demo'){
        const expires=Math.floor((Date.now()+30*minute)/1000);
        return reply({code:await demoCode(env,expires.toString(16)),expires:expires*1000});
      }
      if(data?.action==='create')return await createRoom(env,data);
      if(data?.action==='read'||data?.action==='revoke')return await accessRoom(env,data);
      return fail('Invalid room request.');
    }catch{return fail('Room service temporarily unavailable. Try again later.',503);}
  }
};
