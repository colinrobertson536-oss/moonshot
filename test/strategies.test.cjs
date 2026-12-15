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
const game=(n,offset=0,minutes=0,odds={A:[1.25,3.75],B:[1.2,3.6]})=>({
  id:'event'+n,start:iso(+new Date(2026,11,10+offset,14,minutes)),sportKey:'americanfootball_nfl',
  outcomes:['Home '+n,'Away '+n],title:'Home '+n+' vs Away '+n,league:'NFL',odds
});
const board=(events,more={})=>({at:now-hour,books:null,imported:true,events,...more});
const games=[game(1),game(2),game(3)];
const cohort=MoonSchedule.day({start:now});

test('one $30 ticket per tier today, strictly increasing loss risk and independent of board order',()=>{
  const b=board([...games,game(4,1),game(5,1),game(6,1)]);
  const untouched=structuredClone(b);
  const tickets=preview([],b,now);
  assert.deepEqual(b,untouched);
  assert.deepEqual(preview([],board(b.events.slice().reverse()),now),tickets);
  assert.deepEqual(tickets.map(t=>t.strategy),['low','medium','high','single']);
  assert.deepEqual(tickets.map(t=>t.cohort),[cohort,cohort,cohort,cohort]);
  assert.deepEqual(tickets.map(t=>t.probability),[.5625,.421875,.1875,.75]);
  assert.ok(tickets[0].loss<tickets[1].loss&&tickets[1].loss<tickets[2].loss);
  assert.equal(new Set(tickets.map(t=>JSON.stringify(t.legs))).size,4);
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
    assert.equal(t.legs.length,t.strategy==='single'?1:t.strategy==='medium'?3:2);
    assert.equal(new Set(t.legs.map(l=>l.id)).size,t.legs.length);
    assert.ok(t.legs.every(l=>MoonSchedule.day(l)===t.cohort));
  }
  assert.deepEqual(preview(tickets,b,now),[]);
  assert.deepEqual(preview([tickets[1]],b,now),[]);
  assert.equal(stats(tickets,now).low.exposure,30);
  assert.deepEqual(Object.keys(stats(tickets,now)),['low','medium','high','single']);
});

test('the single follows the strongest favorite from the same first 24 games and the selected books',()=>{
  const favorite=game('best',0,1,{A:[9,1.15],B:[9,1.13],C:[9,1.16]});
  const overflow=game('late',0,40,{A:[99,1.05]});
  const fillers=Array.from({length:20},(_,i)=>game('f'+i,0,i+2));
  const b=board([overflow,...games,...fillers,favorite],{books:['A','B']});
  const tickets=preview([],b,now),single=tickets[3];
  assert.equal(tickets.length,4);
  assert.equal(single.legs.length,1);
  assert.equal(single.legs[0].id,favorite.id);
  assert.equal(single.legs[0].index,1);
  assert.equal(single.book,'A');
  assert.equal(single.gross,30*1.15);
  assert.equal(single.probability,MoonPricing.side(favorite,1).probability);
  assert.ok(single.picks[0].endsWith(' · Favorite'));
  assert.equal(single.priceSnapshot,tickets[0].priceSnapshot);
  assert.deepEqual(tickets,preview([],board(b.events.slice(1),{books:b.books}),now));
});

test('earlier three-parlay groups stay unchanged and their singles are never backfilled',()=>{
  const original=preview([],board(games),now).slice(0,3);
  const untouched=structuredClone(original);
  assert.deepEqual(preview(original,board(games),now),[]);
  assert.equal(stats(original,now).single.count,0);
  assert.equal(stats(original,now).single.roi,null);
  const tomorrow=now+day;
  const next=preview(original,board([game(11,1),game(12,1),game(13,1)],{at:tomorrow}),tomorrow);
  const summaries=stats([...original,...next],tomorrow);
  assert.equal(summaries.single.count,1);
  assert.equal(summaries.single.exposure,30);
  for(const name of ['low','medium','high'])assert.equal(summaries[name].count,2);
  assert.deepEqual(original,untouched);
});

test('finds maximum probability within each band by independent enumeration including common-book restrictions',()=>{
  const b=board([
    game('a',0,0,{A:[1.42,3.6],B:[1.5,2.6],C:[1.25,4.2]}),
    game('b',0,15,{A:[1.65,2.4],B:[1.8,2.1],C:[1.75,2.2]}),
    game('c',0,30,{B:[2.6,1.5],C:[2.4,1.65]}),
    game('d',0,45,{A:[1.55,2.5],B:[1.7,2.4]}),
    game('e',0,60,{A:[1.04,900],B:[1.5,2.6]})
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
  const inBand={low:p=>p>=.5,medium:p=>p>=.25&&p<.50,high:p=>p>=.05&&p<.25};
  const selected=preview([],b,now);
  assert.equal(selected.length,4);
  for(const t of selected.slice(0,3)){
    assert.equal(t.source,'Live odds');
    assert.ok(b.books.includes(t.book));
    assert.ok(t.gross<=20000);
    assert.ok(inBand[t.strategy](t.probability));
    const highest=Math.max(...candidates.filter(q=>inBand[t.strategy](q.probability)).map(q=>q.probability));
    assert.equal(t.probability,highest);
    const best=Math.max(...candidates.filter(q=>q.probability===highest).map(q=>q.ev));
    assert.ok(Math.abs(t.ev-best)<1e-10);
  }
});

test('50%, 25% and 5% are inclusive only at the lower edge and EV breaks exact probability ties',()=>{
  const boundaries=board([game(1,0,0,{A:[1.5,3]}),game(2,0,0,{A:[1.25,3.75]})]);
  assert.deepEqual(preview([],boundaries,now).map(t=>t.probability),[.5,.25,1/6,.75]);
  const high=board([
    game(1,0,0,{A:[2,2]}),game(2,0,0,{A:[1.5,13.5]}),
    game(3,0,0,{B:[1.01,100]}),game(4,0,0,{B:[1.01,100]})
  ]);
  assert.equal(preview([],high,now)[2].probability,.05);
  const improved=game(4,0,15,{A:[1.5,4.5]});
  const winners=preview([],board([...games,improved]),now);
  assert.equal(winners.length,4);
  for(const t of winners)assert.ok(t.legs.some(l=>l.id===improved.id));
});

test('no incomplete cohorts, unsupported feeds, outside books, stale prices or future information',()=>{
  assert.deepEqual(preview([],board(games.slice(0,2)),now),[]);
  assert.deepEqual(preview([],board([1,2,3].map(i=>game(i,0,0,{A:[2,2]}))),now),[]);
  assert.deepEqual(preview([],board([game(1,1),game(2,1),game(3,1)]),now),[]);
  assert.deepEqual(preview([],board([game(1,1),game(2,2),game(3,3)]),now),[]);
  for(const change of [{at:now+1},{at:now-day-1},{at:NaN},{books:[]},{books:['Other']}]){
    assert.deepEqual(preview([],board(games,change),now),[]);
  }
  assert.equal(preview([],board(games,{at:now-day}),now).length,4);
  for(const change of [
    {priceTime:now-day-1},{priceTime:now+1},{priceTime:NaN},{priceTime:null},{start:iso(now)},{start:'invalid'},
    {start:iso(now-1)},{start:cohort+'T14:00:00'},{start:game(6,1).start},
    {completed:true},{live:true},{started:true},{status:'in_progress'},{status:'post'},
    {status:{type:{state:'in'}}},{cancelled:true},{in_play:true},{market:'totals'},
    {sportKey:'unsupported'},{outcomes:['A','B','Draw']},{odds:{A:[2],B:[2,0]}},{odds:{C:[2,2]}}
  ]){
    assert.deepEqual(preview([],board([games[0],games[1],{...games[2],...change}]),now),[],JSON.stringify(change));
  }
  assert.deepEqual(preview([],board([...games,games[0]]),now),[]);
  assert.deepEqual(preview([],board([games[0],games[1],{...games[2],outcomes:['Away 1','Home 1']}]),now),[]);
  assert.deepEqual(preview([],board(games),Date.parse(games[0].start)),[]);
  const exact=board([games[0],games[1],{...games[2],priceTime:now-day}]);
  assert.equal(preview([],exact,now).length,4);
  assert.ok(preview([],exact,now).every(r=>r.priceSnapshot===iso(now-day)));
});

test('six-hour live and 24-hour imported cutoffs apply to the board and individual prices',()=>{
  for(const imported of [true,false]){
    const oldest=now-(imported?24:6)*hour;
    for(const at of [oldest,oldest-1,now,now+1]){
      const expected=at<oldest||at>now?0:4;
      assert.equal(preview([],board(games,{imported,at}),now).length,expected);
      const rows=[games[0],games[1],{...games[2],priceTime:at}];
      assert.equal(preview([],board(rows,{imported,at:now}),now).length,expected);
    }
  }
});

test('freeze the day, selections and prices across reloads, timezone changes and reschedules',()=>{
  const tickets=preview([],board(games),now);
  const stored=JSON.parse(JSON.stringify(tickets));
  const moved=games.map((e,i)=>({...e,start:game(i,1).start}));
  const tomorrow=now+day;
  const newGames=[game(8),game(9),game(10)];
  assert.deepEqual(preview(stored,board(newGames),now),[]);
  assert.equal(preview([],board(moved,{at:tomorrow}),tomorrow).length,4);
  assert.deepEqual(preview(stored,board(moved,{at:tomorrow}),tomorrow),[]);
  const reassigned=moved.map(e=>({...e,id:'room-'+e.id,outcomes:e.outcomes.slice().reverse()}));
  assert.deepEqual(preview(stored,board(reassigned,{at:tomorrow}),tomorrow),[]);
  const travel=stored.map(r=>({...r,cohort:'2026-12-09'}));
  assert.deepEqual(preview(travel,board(newGames),now),[]);
  assert.deepEqual(stored,tickets);
  assert.equal(preview(stored,board([game(11,1),game(12,1),game(13,1)],{at:tomorrow}),tomorrow).length,4);
});

test('automatic results are usable directly and do not change earlier chart points',async()=>{
  const tickets=preview([],board(games),now);
  const checked=Date.parse(games[0].start)+2*hour;
  const request=async()=>({events:games.map(e=>({competitions:[{
    id:e.id,date:e.start,competitors:e.outcomes.map((name,j)=>({
      team:{displayName:name},winner:j===0,score:j===0?'28':'20'
    })),status:{type:{name:'STATUS_FINAL',completed:true,state:'post'}}
  }]}))});
  const {changes}=await MoonResults.check(tickets,{now:checked,request});
  const settled=tickets.map(t=>changes.get(t));
  assert.deepEqual(settled.map(t=>t.status),['Won','Won','Lost','Won']);
  assert.ok(settled.every(t=>t.auto));
  assert.equal(stats(settled,checked-1).high.open,1);
  assert.deepEqual(stats(settled,checked).low.points,[{time:checked,profit:16.88}]);
  assert.equal(stats(settled,checked).high.profit,-30);
  assert.deepEqual(stats(settled,checked).single,{
    count:1,stake:30,open:0,exposure:0,wins:1,losses:0,voids:0,settled:1,settledStake:30,
    profit:7.5,roi:.25,drawdown:0,points:[{time:checked,profit:7.5}]
  });
  const wrong={...settled[2],status:'Lost',legs:settled[2].legs.map((l,i)=>({
    ...l,checked:checked+i*hour,final:{status:'Lost'}
  }))};
  assert.deepEqual(stats([wrong],checked+3*hour).high.points,[{time:checked,profit:-30}]);
  const later={...settled[1],legs:settled[1].legs.map((l,i)=>({...l,checked:checked+i*hour}))};
  assert.equal(stats([later],checked+hour).medium.open,1);
  assert.deepEqual(stats([later],checked+2*hour).medium.points,[{time:checked+2*hour,profit:28.59}]);
});

test('statistics count only the three daily tiers and the single and leave the input untouched',()=>{
  const daily=preview([],board(games),now);
  const rows=[...daily,...['other','constructor','__proto__'].map(strategy=>({...daily[0],strategy}))];
  const before=structuredClone(rows);
  const current=stats(rows,now);
  assert.deepEqual(current,stats(daily,now));
  for(const id of ['low','medium','high','single'])assert.equal(current[id].exposure,30);
  assert.deepEqual(rows,before);
});

test('365 days of enrollment, settled ROI, exposure, time-sorted profit, drawdown and voids',()=>{
  const ticket=(status,offset,net=0)=>({strategy:'low',stake:30,gross:30+net,
    created:iso(now-10*day),status,settledAt:iso(now-offset*hour)});
  const rows=[ticket('Won',1,20.01),ticket('Lost',4),ticket('Lost',3),ticket('Open',0),
    ticket('Void',1),ticket('Won',5,52.105),ticket('Lost',-1),
    {...ticket('Won',8,1),created:iso(now-365*day)},
    {...ticket('Won',8,1),created:iso(now+1)}];
  const s=stats(rows,now);
  assert.deepEqual(s.low,{count:7,stake:210,open:2,exposure:60,settled:4,settledStake:120,
    wins:2,losses:2,voids:1,profit:12.12,roi:1212/12000,drawdown:60,
    points:[[5,52.11],[4,22.11],[3,-7.89],[1,12.12]].map(([n,profit])=>({time:now-n*hour,profit}))});
  assert.equal(s.medium.roi,null);
  assert.deepEqual(s.high.points,[]);
  const batch=[ticket('Won',1,25),ticket('Lost',1)];
  const result=stats(batch,now).low;
  assert.equal(result.drawdown,5);
  assert.deepEqual(result.points,[{time:now-hour,profit:-5}]);
  assert.deepEqual(stats(batch.reverse(),now).low,result);
});

test('performance uses a rolling save-time window, including its chart and matched comparison',()=>{
  const rows=[1,7,30,90,365,-1].flatMap(age=>preview([],board(games),now).map(r=>({
    ...r,cohort:MoonSchedule.day({start:now-age*day}),created:iso(now-age*day),
    status:r.strategy==='single'?'Won':'Lost',settledAt:iso(now-hour)
  })));
  const saved=structuredClone(rows);
  for(const [i,days] of [7,30,90,365].entries()){
    const {total,stats:detail,matched}=MoonStrategies.performance(rows,now,days);
    const n=i+1;
    assert.equal(total.count,n*4);
    assert.equal(total.profit,n*(-90+7.50));
    assert.equal(total.roi,total.profit/(120*n));
    assert.equal(matched.saved,n);
    assert.equal(matched.participating,n);
    assert.equal(matched.low.settled,n);
    assert.equal(matched.single.profit,7.50*n);
    assert.deepEqual(detail.low.points,[{time:now-hour,profit:-30*n}]);
  }
  assert.deepEqual(MoonStrategies.performance(rows,now).stats,stats(rows,now));
  assert.deepEqual(rows,saved);
});

test('only verified pairs count toward the benchmark, while combined ROI weights every settled stake',()=>{
  const rows=[1,2,3,4,5].flatMap(age=>preview([],board(games),now)
    .filter(r=>r.strategy!=='single'||age!==5)
    .map(r=>({...r,cohort:MoonSchedule.day({start:now-age*day}),created:iso(now-age*day),
      status:r.strategy==='single'?['','Won','Open','Void','Won'][age]:r.strategy==='low'?'Lost':'Open',
      settledAt:iso(now+(r.strategy==='single'&&age===4?1:-1)*hour),gross:82.105})));
  const {total,matched}=MoonStrategies.performance(rows,now,7);
  assert.equal(matched.saved,5);
  assert.equal(matched.participating,4);
  assert.equal(matched.low.settled,1);
  assert.equal(matched.low.profit,-30);
  assert.equal(matched.single.profit,52.11);
  assert.equal(total.count,19);
  assert.equal(total.settled,6);
  assert.equal(total.voids,1);
  assert.equal(total.open,12);
  assert.equal(total.exposure,360);
  assert.equal(total.profit,-97.89);
  assert.equal(total.roi,-9789/18000);
  assert.equal(MoonStrategies.result(rows[3],now).netCents,5211);
  const later=MoonStrategies.performance(rows,now+hour,7);
  assert.equal(later.matched.single.settled,2);
  assert.equal(later.total.profit,-45.78);
});
