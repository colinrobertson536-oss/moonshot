'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/ticket-legs.js');
require('../src/scoreboard.js');
require('../src/results.js');
require('../src/tracker-import.js');
const {merge, maxTickets, maxBytes} = MoonTrackerImport;
const created = '2026-01-02T17:00:00Z';
const start = '2026-01-03T18:00:00Z';
const leg = n => ({id:'id'+n, sportKey:'americanfootball_nfl', start, outcomes:['Home '+n,'Away '+n], index:0});
const pick = n => 'NFL · Home '+n+' (Home '+n+' vs Away '+n+') −200 · Favorite';
const ticket = (...ns) => ({
  source:'Live odds', created, stake:30, gross:30*1.5**ns.length, probability:.64**ns.length, book:'Book',
  status:'Open', picks:ns.map(pick), legs:ns.map(leg)
});
const read = (...rows) => merge([], JSON.stringify(rows));

test('new records come first, existing object references and statuses survive, repeated imports are idempotent', () => {
  const first = Object.freeze({...ticket(1), manual:true, status:'Void'});
  const second = Object.freeze({...ticket(2), auto:true, status:'Won'});
  const existing = Object.freeze([first,second]);
  const file = '\uFEFF'+JSON.stringify([ticket(3),ticket(2),ticket(4),ticket(3),ticket(1)]);
  const {records,...counts} = merge(existing,file);
  assert.deepEqual(counts,{added:2,duplicates:3,settled:0,manual:0,open:2});
  assert.deepEqual(records.map(r=>r.legs[0].id),['id3','id4','id1','id2']);
  assert.equal(records[2], first);
  assert.equal(records[3], second);
  const replay = merge(records,file);
  assert.equal(replay.duplicates,5);
  assert.equal(replay.added,0);
  assert.deepEqual(replay.records,records);
});

test('dedupe uses ordered-independent picks, canonical time, selected side and monetary cents', () => {
  const a = ticket(1,2);
  const b = ticket(2,1);
  b.legs = b.legs.map(l=>({...l, id:'replacement-'+l.id, start:'2026-01-03T13:00:00-05:00',
    outcomes:l.outcomes.slice().reverse().map(s=>s.toUpperCase()),index:1}));
  Object.assign(b,{stake:30.00001,gross:67.49999,book:'  BOOK  ',source:'Room odds',status:'Lost',created:start});
  const differentDay = ticket(1,2);
  differentDay.legs[1].start='2026-01-04T18:00:00Z';
  const otherSide = ticket(1,2);
  otherSide.legs[1].index=1;
  otherSide.picks[1]='NFL · Away 2 (Home 2 vs Away 2) +180 · Underdog';
  const otherTime = ticket(1,2);
  otherTime.legs[1].start='2026-01-03T23:00:00Z';
  const result = read(a,b,differentDay,otherSide,otherTime,{...a,stake:31},{...a,gross:67.51},{...a,book:'Other'});
  assert.equal(result.added,7);
  assert.equal(result.duplicates,1);
  assert.equal(result.records[0].status,'Open');
});

test('preserve manual and settled tickets, discard untrusted grades and permit clean score checks', () => {
  const rows = ['Won','Lost','Void','Open','Open'].map((status,i)=>{
    const row = ticket(i+1);
    Object.assign(row,{status,auto:i<2,manual:i===2||i===3});
    Object.assign(row.legs[0],{checked:9e15,failed:true,final:{status:'Won',score:'untrusted'}});
    return row;
  });
  const {records,settled,open,manual} = read(...rows);
  assert.deepEqual([settled,open,manual],[3,2,4]);
  assert.deepEqual(records.map(r=>r.status),rows.map(r=>r.status));
  assert.ok(records.every(r=>!r.auto && !r.legs[0].final && !r.legs[0].checked && !r.legs[0].failed));
  const plan = MoonResults.plan(records,Date.parse(start)+1);
  assert.deepEqual([...plan.links.keys()], [records[4].legs[0]]);
  assert.ok(MoonResults.active(MoonResults.resume(records[1])));
});

test('recover legacy selections, keep confirmed dates, keep older free-text tickets manual', () => {
  const old = ticket(1);
  delete old.legs;
  const dated = MoonResults.confirmDates(MoonResults.prepare(old),['20260103']);
  const free = {...old,picks:['Old paper pick'],status:'Won'};
  delete free.probability;
  const {records} = read(old,dated,free);
  assert.equal(records[0].legs[0].legacy,true);
  assert.equal(records[0].legs[0].date,undefined);
  assert.equal(records[1].legs[0].date,'20260103');
  assert.deepEqual(records[2].legs,[null]);
  assert.ok(records[2].manual);
  assert.equal(MoonResults.plan(records,Date.parse(start)).links.size,1);
  dated.legs[0].date='20260229';
  assert.throws(()=>read(dated),/game date/);
});

test('restrict fields, preserve source metadata and derive risks from ticket values', () => {
  const r = {...ticket(1), source:'Imported odds', priceSource:'https://example.org/odds/2026-01-03',
    priceSnapshot:created, paperScreen:true, implied:.01, loss:.99, apiKey:'unused', arbitrary:{extra:true}};
  r.legs[0].credentials='unused';
  const raw=JSON.stringify([r]).replace('{"source"', '{"__proto__":{"polluted":true},"source"');
  const [safe] = merge([],raw).records;
  assert.equal(safe.implied,r.stake/r.gross);
  assert.equal(safe.loss,1-r.probability);
  assert.equal(safe.priceSource,r.priceSource);
  assert.equal(Date.parse(safe.priceSnapshot),Date.parse(created));
  assert.ok(safe.paperScreen && !safe.apiKey && !safe.arbitrary && !safe.legs[0].credentials);
  assert.ok(!Object.hasOwn(safe,'__proto__') && !({}).polluted);
  assert.equal(read({...r,priceSource:'https://example.org/?token=private'}).records[0].priceSource,undefined);
});

test('abort the entire file for invalid fields even if the faulty ticket would be a duplicate', () => {
  const good = ticket(1);
  const current = Object.freeze([good]);
  for (const bad of [
    {stake:0}, {stake:'30'}, {gross:29.99}, {gross:1e40}, {probability:1.01}, {manual:'false'},
    {source:'Demo data'}, {created:'2026-02-30T00:00:00Z'}, {book:'Bad\u0000Book'}, {status:'Pending'},
    {picks:['<script>']}, {picks:[]}, {picks:Array(13).fill('A')}, {legs:[]}, {legs:[null,null]},
    {legs:[{...leg(1),index:1}]}, {legs:[{...leg(1),index:2}]}, {legs:[{...leg(1),start:'yesterday'}]},
    {legs:[{...leg(1),sportKey:'../../unknown'}]}, {legs:[{...leg(1),outcomes:['A','A']}]},
    {legs:[{...leg(1),outcomes:['A','B']}]}, {legs:[leg(1),leg(1)],picks:[pick(1),pick(1)]}
  ]) {
    assert.throws(()=>merge(current,JSON.stringify([ticket(2),{...good,...bad}])),/Ticket 2/);
  }
  assert.deepEqual(current,[ticket(1)]);
});

test('bound file size in UTF-8 bytes, ticket count and JSON shape', () => {
  for (const raw of [null,'','{','{}','[]','[null]',JSON.stringify(Array(maxTickets+1).fill(null))]) {
    assert.throws(()=>merge([],raw));
  }
  assert.throws(()=>merge([], 'ë'.repeat(maxBytes/2+1)), /4 MB/);
});
