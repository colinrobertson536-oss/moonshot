'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['schedule','ticket-legs','pricing','scoreboard','results','strategies','daily','odds']){
  require('../src/'+name+'.js');
}
const key='moonshot.risk.v1',legacyKey='moonshot.strategies.v1',tracker='moonshot.paper.v1';
const morning=d=>+new Date(2026,11,d,9);
const iso=t=>new Date(t).toISOString();
const board=d=>({at:morning(d)-12000,events:[0,1,2].map(i=>({
  id:'g'+d+'-'+i,sportKey:'americanfootball_nfl',league:'NFL',outcomes:['Home '+d+i,'Away '+d+i],
  odds:{A:[1.25,3.75]},start:iso(+new Date(2026,11,d,15,i))
}))});
function sandbox(){
  const map=new Map([[tracker,'preserved']]);
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
  const env={map,storage,now:morning(10),board:board(10)};
  env.load=()=>MoonDaily.create({currentBoard:()=>env.board,storage,clock:()=>env.now});
  return env;
}
test('opt-in persists, repeated checks and re-opening do not enroll a second set or mutate any other history',async()=>{
  const env=sandbox();
  const legacy=MoonStrategies.preview([],board(11),morning(11)).slice(0,3);legacy[0].strategy='ev';
  env.map.set(legacyKey,JSON.stringify(legacy));
  const first=env.load(),other=env.load();
  first.refresh();assert.equal(first.state().enabled,false);assert(!env.map.has(key));
  assert(!('legacy' in first.state()));
  first.setEnabled(true);
  const saved=env.map.get(key);
  other.refresh();await first.check();const again=env.load();again.refresh();
  assert.equal(again.state().enabled,true);assert.equal(again.state().history.length,4);
  assert.equal(env.map.get(key),saved);
  assert.equal(env.map.get(legacyKey),JSON.stringify(legacy));assert.equal(env.map.get(tracker),'preserved');
  assert.equal(again.preview().length,0);
});
test('wait for usable feed, capture a complete set on new data and leave missing days out of ROI',()=>{
  const env=sandbox();env.board=null;
  const daily=env.load();daily.setEnabled(true);assert.match(daily.state().message,/Waiting/);
  env.board=board(11);daily.refresh();assert.equal(daily.state().history.length,0);
  env.now=morning(11);env.board.at-=7*3600000;daily.refresh();assert.match(daily.state().message,/expired/);
  env.board=board(11);daily.refresh();
  assert.equal(daily.state().history.length,4);
  assert.equal(daily.state().missed.length,1);assert.equal(daily.state().missed[0].date,'2026-12-10');
  daily.setEnabled(false);
  env.now=morning(12);env.board=board(12);daily.refresh();
  assert.equal(daily.state().history.length,4);
  env.now=morning(14);env.board=board(14);daily.setEnabled(true);
  const state=daily.state();
  assert.equal(state.history.length,8);
  assert.deepEqual(state.missed.map(m=>m.date),['2026-12-13','2026-12-12','2026-12-10']);
  assert.match(state.missed[0].reason,/No check/);assert.match(state.missed[1].reason,/off/);
  assert.equal(MoonStrategies.stats(state.history,env.now).low.roi,null);
});
test('manual preview can only save unchanged prices for the same day, including with automatic tracking off',()=>{
  const env=sandbox(),daily=env.load();
  const preview=daily.preview();assert.equal(preview.length,4);
  env.board.at++;assert.throws(()=>daily.confirm(preview),/changed/);
  assert(!env.map.has(key));daily.confirm(daily.preview());assert.equal(daily.state().history.length,4);
  assert.throws(()=>daily.confirm(preview));assert.equal(daily.state().enabled,false);
});
test('an existing three-parlay day stays frozen, a new day gets the single benchmark',()=>{
  const env=sandbox(),history=MoonStrategies.preview([],board(10),morning(10)).filter(r=>r.strategy!=='single');
  env.map.set(key,JSON.stringify({history,enabled:true,startedAt:env.now,checks:{}}));
  const service=env.load();service.refresh();assert.deepEqual(service.state().history,history);
  env.now=morning(11);env.board=board(11);service.refresh();
  const saved=service.state().history;
  assert.equal(saved.length,7);
  assert.deepEqual(saved.slice(4),history);
  assert.deepEqual(saved.filter(r=>r.strategy==='single').map(r=>r.cohort),['2026-12-11']);
});
test('corrupt or unavailable storage blocks writes and prevents silent loss',()=>{
  {
    const env=sandbox();env.map.set(key,'{"damaged":true}');
    const daily=env.load();daily.refresh();
    assert(daily.state().problem);assert.throws(()=>daily.setEnabled(true));assert.equal(env.map.get(key),'{"damaged":true}');
  }
  const env=sandbox();env.storage.setItem=()=>{throw new Error('Quota');};
  const daily=env.load();assert.throws(()=>daily.setEnabled(true));assert.equal(daily.state().enabled,false);
});
test('live market carries its actual update time and invalid, live or stale prices stay out',t=>{
  const now=morning(10);
  t.mock.method(Date,'now',()=>now);
  const game=(id,time,extra={})=>({id,sport_key:'americanfootball_nfl',home_team:'Home',away_team:'Away',
    commence_time:iso(now+600000),bookmakers:[{title:'A',last_update:time,
      markets:[{key:'h2h',outcomes:[{name:'Home',price:1.25},{name:'Away',price:3.75}]}]}],...extra});
  const events=MoonOdds.parse([game('usable',iso(now-5000)),game('bad','bad'),game('future',iso(now+50)),
    game('old',iso(now-7*3600000)),game('live',iso(now),{status:'live'})],{upcomingOnly:true});
  assert.equal(events.length,1);assert.equal(events[0].priceTime,now-5000);
});
