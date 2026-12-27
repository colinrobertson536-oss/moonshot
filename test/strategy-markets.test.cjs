'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['odds','weekend-board','strategy-markets','pricing','ticket-legs','schedule','scoreboard','results','strategies']){
  require('../src/'+name+'.js');
}

const hour=3600000,now=+new Date(2026,11,10,9),at=now-hour;
const iso=t=>new Date(t).toISOString();
function game(n){
  const names=['Amber '+n,'Indigo '+n];
  return {id:'test-'+n,sport_key:'americanfootball_nfl',sport_title:'NFL',
    commence_time:iso(now+(n+1)*hour),home_team:names[0],away_team:names[1],
    bookmakers:['First','Better'].map((title,i)=>({
      title,key:title.toLowerCase(),last_update:iso(at-i*60000),
      markets:[{key:'h2h',outcomes:names.map((name,j)=>({name,price:(i?[1.25,3.75]:[1.2,3.6])[j]}))}]
    }))};
}
const board=()=>({timestamp:iso(at),source:'https://prices.example.org/games?league=football#today',data:[game(1),game(2),game(3)]});

test('live markets copy the full feed and stay independent of changing book filters, teams and prices',()=>{
  const markets=MoonStrategyMarkets.create();
  assert.equal(markets.current(),null);
  const events=MoonOdds.parse(board().data);
  markets.live(events,at);
  const initial=structuredClone(markets.current());
  assert.deepEqual(initial,{events,books:null,at,imported:false,marketSource:'Live feed'});
  const userBoard={events,books:['First'],at,imported:false};
  const personal=MoonStrategies.preview([],userBoard,now);
  assert.equal(personal.length,4);
  assert.ok(personal.every(t=>t.book==='First'));
  const independent=MoonStrategies.preview([],markets.current(),now);
  assert.equal(independent.length,4);
  assert.ok(independent.every(t=>t.book==='Better'&&t.stake===30));
  userBoard.books.length=0;
  events[0].odds.Better[0]=12;
  delete events[1].odds.Better;
  events[2].outcomes[0]='Changed';
  events[0].start=iso(now-1);
  events.pop();
  assert.deepEqual(markets.current(),initial);
  assert.deepEqual(MoonStrategies.preview([],markets.current(),now),independent);
});

test('an odds import keeps source hostname, original board time and oldest price time, ignoring book filters',()=>{
  const markets=MoonStrategyMarkets.create(),raw=board();
  markets.load('\uFEFF'+JSON.stringify({...raw,books:['First']}),now);
  const slate=markets.current();
  assert.equal(slate.marketSource,'prices.example.org');
  assert.equal(slate.at,at);
  assert.equal(slate.imported,true);
  assert.equal(slate.books,null);
  assert.equal(slate.events.length,3);
  assert.ok(slate.events.every(e=>e.priceTime===at-60000));
  const picks=MoonStrategies.preview([],slate,now);
  assert.equal(picks.length,4);
  assert.ok(picks.every(t=>t.priceSnapshot===iso(at-60000)&&t.book==='Better'));
  for(const source of ['http://untrusted.example.org','invalid',null]){
    markets.load(JSON.stringify({...raw,source}),now);
    assert.equal(markets.current().marketSource,'Strategy snapshot');
  }
});

test('Tracker files, Weekend replacements and embedded ticket data cannot replace an active market feed',()=>{
  const markets=MoonStrategyMarkets.create(),raw=board();
  markets.live(MoonOdds.parse(raw.data),at);
  const before=structuredClone(markets.current());
  const ticket={stake:30,picks:['Amber'],status:'Open',legs:[{id:'event-1'}]};
  for(const payload of [
    [ticket],{format:'moonshot-weekend-v1',board:raw,previous:[ticket],replacements:[ticket]},
    {...raw,format:'moonshot-weekend-v1'},{...raw,data:[...raw.data,ticket]},
    ...[{picks:[]},{legs:[]},{stake:0},{strategy:'low'},{status:'Open'}].map(field=>
      ({...raw,data:[...raw.data,{...game(4),...field}]}))
  ]){
    assert.throws(()=>markets.load(JSON.stringify(payload),now),/ticket|odds board/i);
    assert.deepEqual(markets.current(),before);
  }
});

test('stale, future, started, malformed and empty imports leave the previous strategy board intact',()=>{
  const markets=MoonStrategyMarkets.create(),raw=board();
  markets.load(JSON.stringify(raw),now);
  const before=structuredClone(markets.current());
  const stale=now-24*hour-1;
  const outdated=game(4);
  for(const book of outdated.bookmakers)book.markets[0].last_update=iso(stale);
  for(const text of [
    '{',null,JSON.stringify({...raw,data:[]}),
    ...[iso(stale),iso(now+1),'bad',null].map(timestamp=>JSON.stringify({...raw,timestamp})),
    ...[outdated,{...game(5),commence_time:iso(now)},{...game(6),live:true}].map(g=>JSON.stringify({...raw,data:[g]}))
  ]){
    assert.throws(()=>markets.load(text,now));
    assert.deepEqual(markets.current(),before);
  }
});

test('the daily comparison rejects an aged live feed and stale individual live prices',()=>{
  const markets=MoonStrategyMarkets.create(),events=MoonOdds.parse(board().data);
  for(const badTime of [now-6*hour-1,now+1]){
    markets.live(events,badTime);
    assert.deepEqual(MoonStrategies.preview([],markets.current(),now),[]);
    markets.live(events.map(e=>({...e,priceTime:badTime})),at);
    assert.deepEqual(MoonStrategies.preview([],markets.current(),now),[]);
  }
});
