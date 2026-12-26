const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../src/ticket-legs.js');
require('../src/scoreboard.js');
require('../src/results.js');
const {plan,check,manual,resume,confirmDates,prepare,day,validDate,getBoard}=MoonResults;
const start='2026-12-13T20:00:00Z';
const now=Date.parse('2026-12-14T00:30:00Z');
const key='americanfootball_nfl';
const side=(n,index=0,sportKey=key)=>({id:'game'+n,sportKey,start,index,outcomes:['Home '+n,'Away '+n]});
const fixture=(n,finished=true,tie=false)=>({competitions:[{
  id:String(n),date:start,competitors:[{team:{displayName:'Away '+n},winner:false,score:'20'},
  {team:{displayName:'Home '+n},winner:!tie,score:tie?'20':'28'}],
  status:{type:finished?{name:'STATUS_FINAL',completed:true,state:'post'}:{name:'STATUS_IN_PROGRESS',completed:false,state:'in'}}
}]});
const record=(...legs)=>({source:'Hosted odds',created:'2026-12-12T15:00:00Z',status:'Open',legs,picks:legs.map((_,i)=>'Pick '+i),stake:30,gross:100});
const request=async()=>({events:[fixture(1),fixture(2),fixture(3,false),fixture(4,true,true)]});

test('college aliases require the entire matchup and board date suggestions reject duplicates',()=>{
  const leg={sportKey:'basketball_ncaab',outcomes:['Tenn-Martin Skyhawks','East Panthers'],index:0,legacy:true,start:null};
  const event={...side(1,0,'basketball_ncaab'),outcomes:['East Panthers','UT Martin Skyhawks']};
  assert.equal(MoonScoreboard.boardDate(leg,[event]),start);
  assert.equal(MoonScoreboard.boardDate(leg,[event,event]),null);
  assert.equal(MoonScoreboard.boardDate(leg,[{...event,sportKey:'basketball_wncaab'}]),null);
  assert.equal(MoonScoreboard.boardDate(leg,[{...event,outcomes:['East Panthers','Skyhawks']}]),null);
  const game=fixture(1);
  game.competitions[0].competitors.forEach((c,i)=>c.team.displayName=event.outcomes[i]);
  assert.equal(MoonScoreboard.match(leg,MoonScoreboard.parse(leg.sportKey,{events:[game]})).status,'Won');
});

test('one league/day call covers multiple single and parlay tickets even after restart',async()=>{
  const tickets=[record(side(1)),record(side(1),side(2)),record(side(2,1)),record(side(1),side(3)),record(side(1,1),side(3)),record(side(4))];
  const calls=[];
  const {changes}=await check(tickets,{now,request:async(...args)=>{calls.push(args);return request();}});
  assert.deepEqual(calls,[[key,'20261213']]);
  const next=tickets.map(t=>changes.get(t));
  assert.deepEqual(next.map(r=>r.status),['Won','Won','Lost','Open','Lost','Open']);
  assert.equal(next[5].legs[0].final.status,'Review');
  assert.equal(next[0].legs[0].final.score,'Home 1 28–20 Away 1');
  assert.equal(tickets[0].legs[0].final,undefined);
  const restored=JSON.parse(JSON.stringify(next)).map(prepare);
  // Game 3 is still on: its live score is stored and rechecked every 2 minutes.
  assert.deepEqual(next[3].legs[1].live,{score:'Home 3 28–20 Away 3',detail:'',leading:true,at:now});
  assert.equal(next[0].legs[0].live,null);
  assert.equal(plan(restored,now+60000).jobs.size,0);
  assert.equal(plan(restored,now+2*60000).jobs.size,1);
  const updated=await check(restored,{now:now+16*60000,request:async()=>({events:[fixture(3)]})});
  assert.equal(updated.changes.size,2);
  assert.equal(updated.changes.get(restored[3]).status,'Won');
  assert.equal(updated.changes.get(restored[4]).status,'Lost');
});
test('manual results including open and void remain pinned until resumed',async()=>{
  const t=record(side(1));
  const pinned=['Won','Lost','Open','Void'].map(status=>manual(t,status));
  pinned.push({...t,status:'Lost'},{...t,status:'Won'},{...t,status:'Void'});
  assert.equal(plan(pinned,now,true).jobs.size,0);
  const original=resume(pinned[3]);
  assert.equal((await check([original],{now,request})).changes.get(original).status,'Won');
  assert.throws(()=>manual(t,'Other'));
});
test('failure or missing data never creates a loss or a win by default',async()=>{
  const a=record(side(1),side(2,0,'basketball_nba'));
  const b=record(side(1),null);
  const c=record(side(1),side(2,0,'soccer_epl'));
  const d=record(side(1),side(7));
  const out=await check([a,b,c,d],{now,request:async sport=>{if(sport!==key)throw new Error();return request();}});
  assert.equal(out.errors,1);
  assert.ok(out.changes.get(a).legs[1].failed);
  for(const next of out.changes.values())assert.equal(next.status,'Open');
  assert.equal(plan([out.changes.get(a)],now,true).jobs.size,1);
  assert.equal(plan([record(side(2,0,'soccer_epl'))],now,true).jobs.size,0);
});
test('future tickets skip requests, old unmatched games get catch-up and Check now',async()=>{
  const ticket=record(side(9));
  assert.equal(plan([ticket],Date.parse(start)-1,true).jobs.size,0);
  const later=now+10*86400000;
  const out=await check([ticket],{now:later,request});
  const next=out.changes.get(ticket);
  assert.equal(next.status,'Open');
  assert.equal(plan([next],later+86400000).jobs.size,0);
  assert.equal(plan([next],later+86400000,true).jobs.size,1);
  assert.equal(plan([next],later,true).jobs.size,1);
  assert.equal(plan(Array.from({length:40},(_,i)=>record({...side(1),start:new Date(now-i*86400000).toISOString()})),now).jobs.size,24);
});
test('older picks need user-confirmed dates and a unique pairing',async()=>{
  const old=prepare({source:'Live odds',status:'Open',picks:['NFL · Home 1 (Home 1 vs Away 1) +110 · Underdog']});
  assert.equal(plan([old],now,true).jobs.size,0);
  assert.throws(()=>confirmDates(old,['20260230']));
  const ready=confirmDates(old,['20261213']);
  const wrong=confirmDates(old,['20261212']);
  const repeated=fixture(1);repeated.competitions[0].id='other';
  assert.equal((await check([ready],{now,request})).changes.get(ready).status,'Won');
  assert.equal((await check([wrong],{now,request})).changes.get(wrong).status,'Open');
  assert.equal((await check([ready],{now,request:async()=>({events:[fixture(1),repeated]})})).changes.get(ready).status,'Open');
});
test('Eastern calendar across UTC midnight, DST and late UFC cards',()=>{
  assert.equal(day('2026-03-08T04:59:59Z'),'20260307');
  assert.equal(day('2026-11-01T04:01:00Z'),'20261101');
  assert.equal(validDate('20250229'),false);
  assert.equal(validDate('20240229'),true);
  const ufc={...side(5,1,'mma_mixed_martial_arts'),start:'2026-12-13T05:20:00Z'};
  assert.deepEqual([...plan([record(ufc)],now).jobs.keys()],['mma_mixed_martial_arts:20261213','mma_mixed_martial_arts:20261212']);
});
test('cancel and late results do not override edits or resurrect removed tickets',async()=>{
  const old=record(side(1));
  const current=manual(old,'Void');
  const out=await check([old],{now,request});
  assert.equal(out.changes.has(current),false);
  let canceled=false;
  const result=await check([old],{now,request:async()=>{canceled=true;return request();},canceled:()=>canceled});
  assert.equal(result.changes.size,0);
});
test('browser and desktop score requests take only allowlisted league and date',async t=>{
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;delete globalThis.moonScores;});
  let args;
  globalThis.fetch=async(...call)=>{args=call;return {ok:true,json:request};};
  await getBoard('basketball_wncaab','20261213');
  assert.equal(args[0],'https://site.api.espn.com/apis/site/v2/sports/basketball/womens-college-basketball/scoreboard?dates=20261213&groups=50&limit=500');
  assert.equal(args[1].credentials,'omit');
  assert.equal(args[1].redirect,'error');
  assert.equal(args[1].headers,undefined);
  globalThis.moonScores=async(...call)=>{args=call;return request();};
  await getBoard(key,'20261213');
  assert.deepEqual(args,[key,'20261213']);
  await assert.rejects(getBoard('constructor','20261213'));
  await assert.rejects(getBoard(key,'20261213&foo=1'));
});
