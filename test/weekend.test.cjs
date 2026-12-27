'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
for (const module of ['pricing','stake','schedule','scoreboard','ticket-legs','weekend']) require('../src/'+module+'.js');
const {days,generate} = MoonWeekend;
const at = (day,hour=12) => new Date(2026,11,day,hour).getTime();
const now = at(14);
const event = (id, day=19, hour=18) => ({
  id:String(id), sportKey:'americanfootball_nfl', start:new Date(at(day,hour)).toISOString(),
  outcomes:['Home '+id,'Away '+id],odds:{A:[1.4,3.2],B:[1.43,3.12]}
});
const slate = Array.from({length:18},(_,i)=>event(i,18+i%3));
const key = t => t.legs.map(l=>l.id).sort().join(',');

test('local weekend spans Friday through Sunday, including across year and DST boundaries', () => {
  for (let d=14;d<=20;d++) {
    const result = days(at(d,23));
    assert.deepEqual(result.map(x=>x.key),['2026-12-18','2026-12-19','2026-12-20']);
    assert.deepEqual(result.map(x=>x.ended),[d>18,d>19,false]);
    assert.deepEqual(result.map(x=>x.date.getDay()),[5,6,0]);
  }
  assert.equal(days(at(21,0))[0].key,'2026-12-25');
  assert.equal(days(at(31))[0].key,'2027-01-01');
  assert.deepEqual(days(+new Date(2026,2,8,13)).map(x=>x.ended),[true,true,false]);
});

test('shuffle is repeatable, varied, same-day, one book and never takes both sides', () => {
  const original = structuredClone(slate);
  const result = generate(slate,{now});
  assert.equal(result.eligible,18);
  const tickets = result.tickets;
  assert.equal(tickets.length,10);
  assert.equal(new Set(tickets.map(key)).size,10);
  assert.equal(new Set(tickets.map(t=>t.day)).size,3);
  assert.ok(tickets.some(t=>t.gross>=270 && t.gross<=330));
  assert.ok(tickets.some(t=>t.gross<150));
  const sides = new Map();
  for (const t of tickets) {
    assert.ok([2,3].includes(t.legs.length));
    assert.equal(new Set(t.legs.map(l=>l.id)).size,t.legs.length);
    for (const l of t.legs) {
      assert.equal(MoonSchedule.day(slate[+l.id]),t.day);
      if (sides.has(l.id)) assert.equal(sides.get(l.id),l.index);
      sides.set(l.id,l.index);
    }
    const quote = MoonPricing.quote(slate,t.legs,30);
    assert.deepEqual(t,{...quote,day:t.day,stake:30,loss:1-quote.probability});
  }
  assert.deepEqual(generate(slate,{now}),result);
  assert.notDeepEqual(generate(slate,{now,seed:5}),result);
  assert.deepEqual(slate,original);
});

test('two games produce one parlay, incompatible days and disjoint or partial prices produce none', () => {
  const a = event('a'), b = event('b'), c = event('c',20);
  const {tickets} = generate([a,b,c],{now,stake:45,keys:['2026-12-19'],books:['B']});
  assert.equal(tickets.length,1);
  assert.equal(tickets[0].book,'B');
  assert.equal(tickets[0].stake,45);
  assert.equal(tickets[0].minSources,2);
  assert.equal(generate([a,c],{now}).tickets.length,0);
  assert.equal(generate([a,b],{now,keys:[]}).tickets.length,0);
  assert.equal(generate([a,b],{now,books:[]}).tickets.length,0);
  assert.equal(generate([a,{...b,odds:{C:[1.8,2],A:[2],B:[2,NaN]}}],{now}).tickets.length,0);
});

test('unstarted weekend games only, malformed or ambiguous events are excluded', () => {
  const invalid = [
    event('Friday',18), event('cutoff',19,12),event('outside',21),event('dup'),event('dup'),
    {...event('bad'),start:'invalid'}, {...event('live'),status:'Live'}, {...event('x'),completed:true},
    {...event('line'),market:'spread'}, {...event('missing'),odds:{A:[2]}},null
  ];
  assert.deepEqual(generate(invalid,{now:at(19)}),{eligible:0,tickets:[]});
  assert.equal(generate([...invalid,event('near',19,13),event('late',19,23)],{now:at(19)}).tickets.length,1);
});

test('aliased matchups and tracked game sets cannot reappear with swapped order, new IDs, books or stakes', () => {
  const a = {...event('a'),outcomes:['Los Angeles Rams','Team B']}, b=event('b');
  const alias = {...event('alias',19,19),outcomes:['Team B','LA Rams']};
  assert.deepEqual(generate([a,alias],{now}),{eligible:1,tickets:[]});
  const {tickets} = generate([a,b],{now});
  assert.equal(generate([a,b],{now,records:tickets}).tickets.length,0);
  const records = [{book:'Other',stake:99,legs:[MoonTicketLegs.fromEvent(b,0),MoonTicketLegs.fromEvent(a,0)]}];
  assert.equal(generate([alias,b],{now,records}).tickets.length,0);
  const next = generate(slate,{now,records:generate(slate,{now}).tickets});
  const previous = new Set(generate(slate,{now}).tickets.map(key));
  assert.ok(next.tickets.every(t=>!previous.has(key(t))));
});

test('floor and gross cap are enforced, including exact cents at the boundary', () => {
  const pair = [event('a'),event('b')].map(e=>({...e,odds:{A:[2,2]}}));
  for (const stake of [0,1,29.99,30.001,5000.01,NaN]) assert.equal(generate(pair,{now,stake}).tickets.length,0);
  assert.equal(generate(pair,{now,stake:5000}).tickets[0].gross,20000);
});
