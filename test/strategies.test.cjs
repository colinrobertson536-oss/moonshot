'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['schedule','ticket-legs','pricing','scoreboard','results','weekend-board','strategies']){
  require('../src/'+name+'.js');
}
const {preview,stats}=MoonStrategies;
const day=86400000,hour=3600000;
const now=+new Date(2026,11,10,9);
const iso=ms=>new Date(ms).toISOString();
const game=(n,offset=1,minutes=0,odds={A:[2,2],B:[1.91,1.91]})=>({
  id:'event'+n,start:iso(+new Date(2026,11,10+offset,14,minutes)),sportKey:'americanfootball_nfl',
  outcomes:['Home '+n,'Away '+n],title:'Home '+n+' vs Away '+n,league:'NFL',odds
});
const board=(events,more={})=>({at:now-hour,books:null,imported:true,events,...more});
const even=[game(1),game(2),game(3)];
const cohort=MoonSchedule.day(even[0]);

test('one comparable $30 parlay per method, quote and cohort, independent of board order',()=>{
  const b=board([...even,game(4,2),game(5,2),game(6,2)]);
  const untouched=structuredClone(b);
  const tickets=preview([],b,now);
  assert.deepEqual(b,untouched);
  assert.deepEqual(preview([],board(b.events.slice().reverse()),now),tickets);
  assert.deepEqual(tickets.map(t=>t.strategy),['ev','medium','high','ev','medium','high']);
  assert.deepEqual(tickets.map(t=>t.cohort),[cohort,cohort,cohort,...Array(3).fill(MoonSchedule.day(b.events[3]))]);
  for(const t of tickets){
    const q=MoonPricing.quote(b.events,t.legs,30,b.books);
    assert.equal(t.stake,30);
    assert.equal(t.book,'A');
    assert.equal(t.priceSnapshot,iso(now-hour));
    assert.equal(t.created,iso(now));
    assert.equal(t.picks.length,t.legs.length);
    assert.equal(t.probability,q.probability);
    assert.equal(t.gross,q.gross);
    assert.equal(t.ev,q.ev);
    assert.equal(t.loss,1-t.probability);
    assert.equal(t.status,'Open');
    assert.equal(t.probability,t.strategy==='high'?.125:.25);
    assert.equal(t.legs.length,t.strategy==='high'?3:2);
    assert.equal(new Set(t.legs.map(l=>l.id)).size,t.legs.length);
    assert.ok(t.legs.every(l=>MoonSchedule.day(l)===t.cohort));
  }
  assert.deepEqual(preview(tickets,b,now),[]);
  assert.equal(preview([tickets[1]],b,now).length,3);
  assert.equal(stats(tickets,now).ev.exposure,60);
  assert.equal(stats(tickets,now).ev.roi,null);
});

test('finds highest modeled net by independent enumeration including common-book restrictions',()=>{
  const b=board([
    game('a',1,0,{A:[1.42,3.6],B:[1.5,2.6],C:[1.25,4.2]}),
    game('b',1,15,{A:[1.65,2.4],B:[1.8,2.1],C:[1.75,2.2]}),
    game('c',1,30,{B:[2.6,1.5],C:[2.4,1.65]}),
    game('d',1,45,{A:[1.55,2.5],B:[1.7,2.4]}),
    game('e',1,60,{A:[1.04,900],B:[1.5,2.6]})
  ],{books:['A','B'],imported:false});
  const candidates=[];
  function add(start,legs){
    if(legs.length>=2){
      try{
        const q=MoonPricing.quote(b.events,legs,30,b.books);
        if(q.gross<=20000)candidates.push(q);
      }catch{}
    }
    if(legs.length===3)return;
    for(let i=start;i<b.events.length;i++){
      for(const index of [0,1])add(i+1,[...legs,{id:b.events[i].id,index}]);
    }
  }
  add(0,[]);
  const inBand={ev:()=>true,medium:p=>p>=.25&&p<=.50,high:p=>p>=.05&&p<.2};
  const selected=preview([],b,now);
  assert.equal(selected.length,3);
  for(const t of selected){
    assert.equal(t.source,'Live odds');
    assert.ok(b.books.includes(t.book));
    assert.ok(t.gross<=20000);
    assert.ok(inBand[t.strategy](t.probability));
    const best=Math.max(...candidates.filter(q=>inBand[t.strategy](q.probability)).map(q=>q.ev));
    assert.ok(Math.abs(t.ev-best)<1e-10);
  }
});

test('no incomplete cohorts, unsupported feeds, outside books, stale prices or future information',()=>{
  assert.deepEqual(preview([],board(even.slice(0,2)),now),[]);
  assert.deepEqual(preview([],board([game(1,1),game(2,2),game(3,3)]),now),[]);
  for(const change of [{at:now+1},{at:now-day-1},{at:NaN},{books:[]},{books:['Other']}]){
    assert.deepEqual(preview([],board(even,change),now),[]);
  }
  assert.equal(preview([],board(even,{at:now-day}),now).length,3);
  for(const change of [
    {priceTime:now-day-1},{priceTime:now+1},{priceTime:NaN},{start:iso(now)},{start:'invalid'},
    {completed:true},{live:true},{started:true},{status:'in_progress'},{status:'post'},
    {status:{type:{state:'in'}}},{cancelled:true},{in_play:true},{market:'totals'},
    {sportKey:'unsupported'},{outcomes:['A','B','Draw']},{odds:{A:[2],B:[2,0]}},{odds:{C:[2,2]}}
  ]){
    assert.deepEqual(preview([],board([even[0],even[1],{...even[2],...change}]),now),[],JSON.stringify(change));
  }
  assert.deepEqual(preview([],board([...even,even[0]]),now),[]);
  assert.deepEqual(preview([],board([even[0],even[1],{...even[2],outcomes:['Away 1','Home 1']}]),now),[]);
  assert.deepEqual(preview([],board(even),Date.parse(even[0].start)),[]);
  const exact=board([even[0],even[1],{...even[2],priceTime:now-day}]);
  assert.ok(preview([],exact,now).every(r=>r.priceSnapshot===iso(now-day)));
});

test('freeze the day, selections and prices across reloads, timezone changes and reschedules',()=>{
  const tickets=preview([],board(even),now);
  const stored=JSON.parse(JSON.stringify(tickets));
  const moved=even.map((e,i)=>({...e,start:game(i,2).start,odds:{A:[1.5,3]}}));
  const newGames=[game(8),game(9),game(10)];
  assert.deepEqual(preview(stored,board(newGames),now),[]);
  assert.deepEqual(preview(stored,board(moved),now),[]);
  assert.deepEqual(preview(stored,board(moved.map(e=>({...e,id:'room-'+e.id,outcomes:e.outcomes.slice().reverse()}))),now),[]);
  const travel=stored.map(r=>({...r,cohort:'2026-12-10'}));
  assert.deepEqual(preview(travel,board(newGames),now),[]);
  assert.deepEqual(stored,tickets);
  assert.equal(preview(stored,board([game(11,2),game(12,2),game(13,2)]),now).length,3);
});

test('automatic results are usable directly and do not change earlier chart points',async()=>{
  const tickets=preview([],board(even),now);
  const checked=Date.parse(even[0].start)+2*hour;
  const request=async()=>({events:even.map((e,i)=>({competitions:[{
    id:e.id,date:e.start,competitors:e.outcomes.map((name,j)=>({
      team:{displayName:name},winner:j===0,score:j===0?'28':'20'
    })),status:{type:{name:'STATUS_FINAL',completed:true,state:'post'}}
  }]}))});
  const {changes}=await MoonResults.check(tickets,{now:checked,request});
  const settled=tickets.map(t=>changes.get(t));
  assert.ok(settled.every(t=>t.status==='Won'&&t.auto));
  assert.equal(stats(settled,checked-1).high.open,1);
  assert.deepEqual(stats(settled,checked).ev.points,[{time:checked,profit:90}]);
  assert.equal(stats(settled,checked).high.profit,210);
  const wrong={...settled[2],status:'Lost',legs:settled[2].legs.map((l,i)=>({
    ...l,checked:checked+i*hour,final:{status:'Lost'}
  }))};
  assert.deepEqual(stats([wrong],checked+3*hour).high.points,[{time:checked,profit:-30}]);
  const later={...settled[2],legs:settled[2].legs.map((l,i)=>({...l,checked:checked+i*hour}))};
  assert.equal(stats([later],checked+hour).high.open,1);
  assert.deepEqual(stats([later],checked+2*hour).high.points,[{time:checked+2*hour,profit:210}]);
});

test('365 days of enrollment, settled ROI, exposure, time-sorted profit, drawdown and voids',()=>{
  const ticket=(status,offset,net=0)=>({strategy:'ev',stake:30,gross:30+net,
    created:iso(now-10*day),status,settledAt:iso(now-offset*hour)});
  const rows=[ticket('Won',1,20.01),ticket('Lost',4),ticket('Lost',3),ticket('Open',0),
    ticket('Void',1),ticket('Won',5,52.105),ticket('Lost',-1),
    {...ticket('Won',8,1),created:iso(now-365*day)},
    {...ticket('Won',8,1),created:iso(now+1)}];
  const s=stats(rows,now);
  assert.deepEqual(s.ev,{count:7,stake:210,open:2,exposure:60,settled:4,settledStake:120,
    wins:2,losses:2,voids:1,profit:12.12,roi:1212/12000,drawdown:60,
    points:[[5,52.11],[4,22.11],[3,-7.89],[1,12.12]].map(([n,profit])=>({time:now-n*hour,profit}))});
  assert.equal(s.medium.roi,null);
  assert.deepEqual(s.high.points,[]);
  const batch=[ticket('Won',1,25),ticket('Lost',1)];
  const result=stats(batch,now).ev;
  assert.equal(result.drawdown,5);
  assert.deepEqual(result.points,[{time:now-hour,profit:-5}]);
  assert.deepEqual(stats(batch.reverse(),now).ev,result);
});
