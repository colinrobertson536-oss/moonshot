'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/free-odds.js');
const {parse, load, decimal, leagues} = MoonFreeOdds;
const now = Date.parse('2026-12-26T20:00:00Z');
const ml = (home, away, draw) => ({moneyline:{home:{close:{odds:home}, open:{odds:'+100'}}, away:{close:{odds:away}},
  ...(draw ? {draw:{close:{odds:draw}}} : {})}, provider:{name:'DraftKings'}});
const comp = (id, date, home, away, odds, state = 'pre') => ({id, date, status:{type:{state}}, odds:odds ? [odds] : undefined,
  competitors:[{homeAway:'home', team:{displayName:home}}, {homeAway:'away', team:{displayName:away}}]});
const board = (...competitions) => ({events:competitions.map(c => ({id:'e' + c.id, date:c.date, competitions:[c]}))});

test('American prices convert to decimal and junk is rejected', () => {
  assert.equal(decimal('+150'), 2.5);
  assert.ok(Math.abs(decimal('-130') - (1 + 100 / 130)) < 1e-12);
  assert.equal(decimal('EVEN'), 2);
  for (const bad of ['', 'abc', '+50', '-99', null, '1.5']) assert.ok(Number.isNaN(decimal(bad)));
});

test('only upcoming games with a full moneyline become events', () => {
  const raw = board(
    comp('1', '2026-12-27T00:00:00Z', 'Boston Bruins', 'New York Islanders', ml('-130', '+110')),
    comp('2', '2026-12-26T18:00:00Z', 'Past', 'Game', ml('-130', '+110')),
    comp('3', '2026-12-27T01:00:00Z', 'Live', 'Game', ml('-130', '+110'), 'in'),
    comp('4', '2026-12-27T02:00:00Z', 'No', 'Line'),
    comp('5', '2026-12-27T03:00:00Z', 'Bad', 'Price', ml('-130', 'OFF')));
  const events = parse('icehockey_nhl', raw, now);
  assert.equal(events.length, 1);
  const [e] = events;
  assert.deepEqual(e.outcomes, ['Boston Bruins', 'New York Islanders']);
  assert.equal(e.title, 'Boston Bruins vs New York Islanders');
  assert.equal(e.league, 'NHL');
  assert.equal(e.sport, 'Ice Hockey');
  assert.deepEqual(Object.keys(e.odds), ['DraftKings']);
  assert.equal(e.odds.DraftKings[1], 2.1);
  assert.equal(parse('not_a_league', raw, now).length, 0);
});

test('soccer keeps the draw as a third outcome', () => {
  const [e] = parse('soccer_epl', board(comp('9', '2026-12-27T14:00:00Z', 'Coventry City', 'Chelsea', ml('+370', '-155', '+330'))), now);
  assert.deepEqual(e.outcomes, ['Coventry City', 'Chelsea', 'Draw']);
  assert.equal(e.odds.DraftKings.length, 3);
});

test('load asks every league for three days and reports leagues that never answered', async () => {
  const asked = [];
  const fetcher = async (key, date) => {
    asked.push(key + '@' + date);
    if (key === 'baseball_mlb') throw new Error('down');
    if (key === 'icehockey_nhl') return board(comp('1' + date, '2026-12-27T00:00:00Z', 'A', 'B', ml('-130', '+110')));
    return {events:[]};
  };
  const result = await load({now, fetcher});
  assert.equal(asked.length, Object.keys(leagues).length * 3);
  assert.equal(new Set(asked).size, asked.length);
  assert.equal(result.events.length, 3);
  assert.equal(result.book, 'DraftKings');
  assert.match(result.warnings[0], /MLB/);
});
