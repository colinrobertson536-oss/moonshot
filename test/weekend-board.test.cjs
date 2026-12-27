'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
for(const name of ['stake','odds','pricing','schedule','ticket-legs','scoreboard','results','tracker-import','weekend','weekend-board'])require('../src/'+name+'.js');
const now=+new Date(2026,11,14,22);
const timestamp=new Date(now-3600000).toISOString();
const fixture=i=>{
  const home_team='Home '+i,away_team='Away '+i;
  return {id:'x'+i,sport_key:'americanfootball_nfl',sport_title:'NFL',home_team,away_team,
    commence_time:new Date(2026,11,19,12+i).toISOString(),
    bookmakers:[{key:'b',title:'Book',last_update:timestamp,markets:[{key:'h2h',
      outcomes:[{name:home_team,price:-110},{name:away_team,price:105}]}]}]};
};
const {parse,record}=MoonWeekendBoard;
test('the minimum persists in code without modifying old stakes and three-way shares add up to the cent',()=>{
  for(const invalid of [1,29.99,30.001,NaN,Infinity,1000001])assert.equal(MoonStake.valid(invalid),false);
  assert(MoonStake.valid(30));
  assert.equal(MoonStake.split(30),'3 × $10.00 each');
  assert.equal(MoonStake.split(30.01),'2 × $10.00 + 1 × $10.01');
  assert.equal(MoonStake.split(30.02),'1 × $10.00 + 2 × $10.01');
  assert.equal(MoonStake.split(1),'2 × $0.33 + 1 × $0.34');
});
test('weekend boards need trustworthy timing and pregame markets even for future start times',()=>{
  const data=[fixture(0)];
  for(const t of [null,undefined,'',new Date(now+1).toISOString(),new Date(now-86400001).toISOString()]){
    assert.throws(()=>parse({timestamp:t,data},now));
  }
  for(const status of ['live','final','postponed','cancelled',{type:{state:'in'}}])
    assert.throws(()=>parse({timestamp,data:[{...fixture(0),status}]},now));
  data[0].bookmakers[0].last_update='2000-01-01T00:00:00Z';
  assert.throws(()=>parse({timestamp,data},now));
});
test('reprice common book, kickoff, and cap before saving a generated parlay',()=>{
  const data=[fixture(0),fixture(1)],board=parse({timestamp,data},now);
  const t=MoonWeekend.generate(board.events,{now,stake:30}).tickets[0];
  const r=record(t,board,now);
  assert.equal(r.legs.length,2);
  assert.equal(r.priceSnapshot,timestamp);
  assert.equal(r.book,'Book');
  assert.deepEqual(MoonTrackerImport.merge([],JSON.stringify([r])).records,[r]);
  for(const changed of [{book:'Other'},{legs:t.legs.slice(1)},{stake:1},{gross:t.gross+.01},{probability:.999}]){
    assert.throws(()=>record({...t,...changed},board,now));
  }
  assert.throws(()=>record(t,board,now+86400000));
  board.events[0].start=new Date(now).toISOString();
  assert.throws(()=>record(t,board,now));
});
