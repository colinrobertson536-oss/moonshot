'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/scoreboard.js');
const {sports, parse, match} = globalThis.MoonScoreboard;

const cbb = 'basketball_ncaab', nfl = 'americanfootball_nfl', mma = 'mma_mixed_martial_arts';
const start = '2026-08-07T23:00:00.000Z';
const outcomes = ['East St Eagles', 'West Tigers'];
const leg = {sportKey: cbb, start, outcomes, index: 0};
const status = {type: {name: 'STATUS_FINAL', completed: true, state: 'post'}};
const competitors = [
  {team: {displayName: 'West Tigers'}, score: '41', winner: false},
  {team: {displayName: 'East State Eagles'}, score: '51', winner: true}
];
const game = {id: '234', date: start, status, competitors};
const feed = (...competitions) => ({events: [{id: '1', date: start, competitions}]});

test('a complete pair and final winner agree, independent of order or home designation', () => {
  const events = parse(cbb, feed(game));
  assert.equal(events[0].start, start);
  assert.deepEqual(match(leg, events), {status:'Won', score:'East St Eagles 51–41 West Tigers', eventId:'234'});
  assert.equal(match({...leg, index:1}, events).status, 'Lost');
  assert.equal(match({...leg, outcomes:['East St Eagles','North Tigers']}, events), null);
  assert.equal(match({...leg, outcomes:['Eagles','Tigers']}, events), null);
  assert.equal(match({...leg, index:-1}, events), null);
  assert.equal(match({...leg, sportKey:'basketball_wncaab'}, events), null);
  assert.equal(match({...leg, start:'2026-08-08T23:00Z'}, events), null);
  assert.equal(match({...leg, start:'2026-08-07T23:30Z'}, events).status, 'Won');
});

test('the result must be final for this specific competition', () => {
  for (const change of [{completed:false},{state:'in'},{name:'STATUS_CANCELED'},{name:'STATUS_POSTPONED'}]) {
    const raw = feed({...game, status:{type:{...status.type, ...change}}});
    raw.events[0].status = status;
    assert.equal(match(leg, parse(cbb, raw)), null);
  }
  assert.equal(match(leg, parse(cbb, feed({...game,status:null}))), null);
});

test('ties, unclear market rules, missing scores and conflicting winners go to review', () => {
  function check(side, third = false) {
    const record = {...leg, sportKey:nfl, outcomes:third ? [...outcomes,'Draw'] : outcomes};
    const events = parse(nfl,feed({...game,competitors:[{...competitors[0],...side},competitors[1]]}));
    assert.equal(match(record,events).status,'Review');
  }
  check({score:51});
  check({score:'56'});
  check({winner:true});
  check({winner:null});
  check({score:null});
  check({score:'41.5'});
  check({},true);
});

test('older tickets need explicit legacy mode and exactly one possible match on the confirmed date', () => {
  const old = {...leg, start:null, legacy:true};
  const events = parse(cbb,feed(game));
  assert.equal(match({...old, legacy:false},events),null);
  assert.equal(match({...old, start:'bad'},events),null);
  assert.equal(match(old,events).status,'Won');
  assert.equal(match(old,parse(cbb,feed(game,{...game,id:'2',status:null}))),null);
  assert.equal(match(leg,parse(cbb,feed(game,{...game,id:'2'}))),null);
  assert.equal(match(leg,parse(cbb,feed(game,game))).status,'Won');
});

test('MLB doubleheader results cannot be swapped', () => {
  const key = 'baseball_mlb', second = '2026-08-08T02:00:00Z';
  const games = parse(key,feed(game,{...game, id:'2', date:second, competitors:[
    {...competitors[0],winner:true,score:'6'}, {...competitors[1],winner:false,score:'4'}
  ]}));
  const baseball = {...leg,sportKey:key};
  assert.equal(match(baseball,games).status,'Won');
  assert.equal(match({...baseball,start:second},games).status,'Lost');
  assert.equal(match({...baseball,start:'2026-08-08T00:00Z'},games),null);
  assert.equal(match({...baseball,start:null,legacy:true},games),null);
});

test('UFC bouts are matched individually by both full fighter names and session time', () => {
  const fighter = (fullName,winner) => ({athlete:{fullName}, winner});
  const main = {id:'778',date:start,status,competitors:[fighter('Jane García',true),fighter('Taylor Snow',false)]};
  const prelim = {...main,id:'779',competitors:[fighter('Anne García',true),fighter('Ashley Snow',false)]};
  const events = parse(mma,feed(prelim,main));
  const selection = {sportKey:mma,start:'2026-08-08T04:00Z',outcomes:['Taylor Snow','Jane Garcia'],index:1};
  assert.deepEqual(match(selection,events),{status:'Won',score:'Jane Garcia won',eventId:'778'});
  assert.equal(match({...selection,index:0},events).status,'Lost');
  assert.equal(match({...selection,outcomes:['Snow','Garcia']},events),null);
  assert.equal(match({...selection,outcomes:['Taylor Snow','Anne Garcia']},events),null);
  assert.equal(match({...selection,start:'2026-08-08T23:00Z'},events),null);
  for (const flags of [[false,false],[true,true],[true,undefined]]) {
    const bout = {...main,competitors:main.competitors.map((side,index)=>({...side,winner:flags[index]}))};
    assert.equal(match(selection,parse(mma,feed(bout))).status,'Review');
  }
});

test('unsupported sports, wrong feed, bad times and missing opponents cannot grade a leg', () => {
  assert.equal(sports[mma],'mma/ufc');
  assert.deepEqual(parse('soccer_epl',feed(game)),[]);
  assert.deepEqual(parse('constructor',feed(game)),[]);
  assert.deepEqual(parse(cbb,{...feed(game),leagues:[{slug:'womens-college-basketball'}]}),[]);
  for (const raw of [null,{},feed(null),feed({...game,date:'bad'}),feed({...game,competitors:[{},null]})]) {
    assert.deepEqual(parse(cbb,raw),[]);
  }
});
