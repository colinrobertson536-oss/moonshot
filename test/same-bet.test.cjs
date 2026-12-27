'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const store = new Map();
globalThis.localStorage = {getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)};
for (const name of ['stake', 'odds', 'pricing', 'book-logos', 'same-bet']) require('../src/' + name + '.js');
const {legKey, prices, group} = MoonSameBet;
const g = (id, a, b, odds, start = '2026-12-27T03:30:00Z') => ({id, sportKey: 'basketball_nba', league: 'NBA', title: a + ' vs ' + b, start, outcomes: [a, b], odds});
const espn = [g('e1', 'LA Clippers', 'Memphis Grizzlies', {DraftKings: [4.11, 1.25]}), g('e2', 'Vancouver Canucks', 'Calgary Flames', {DraftKings: [2.5, 1.55]})];
const api = [g('a1', 'Los Angeles Clippers', 'Memphis Grizzlies', {FanDuel: [4.3, 1.22], LowVig: [4.21, 1.25]}, '2026-12-27T03:40:00Z'),
  g('a2', 'Vancouver Canucks', 'Calgary Flames', {FanDuel: [2.45, 1.57], LowVig: [2.55, 1.52]})];
const events = [...espn, ...api];

test('the same pick at ESPN and the Odds API gets one key, despite different names and start minutes', () => {
  assert.equal(legKey(espn[0], 0), legKey(api[0], 0));
  assert.notEqual(legKey(espn[0], 0), legKey(espn[0], 1));
});

test('the same bet is priced at every book that has all its legs, top payout first', () => {
  const rows = [{event: espn[0], index: 0}, {event: espn[1], index: 0}];
  const all = prices(events, rows, 30);
  assert.deepEqual(all.map(a => a.book), ['LowVig', 'FanDuel', 'DraftKings']);
  assert.ok(all[0].gross > all[2].gross);
  assert.deepEqual(all[0].legs.map(l => l.id), ['a1', 'a2']);
});

test('duplicates show once at the top payout, or at your book, with the rest listed', () => {
  const build = a => ({book: a.book, gross: a.gross, rows: a.legs.map(l => ({event: events.find(e => e.id === l.id), index: l.index}))});
  const dk = build({book: 'DraftKings', gross: 1, legs: [{id: 'e1', index: 0}, {id: 'e2', index: 0}]});
  const fd = build({book: 'FanDuel', gross: 1, legs: [{id: 'a1', index: 0}, {id: 'a2', index: 0}]});
  const out = group([dk, fd], events, {stake: 30, preferred: '', build});
  assert.equal(out.length, 1);
  assert.equal(out[0].book, 'LowVig');
  assert.deepEqual(out[0].others.map(a => a.book), ['FanDuel', 'DraftKings']);
  assert.equal(out[0].best, null);
  MoonSameBet.set('DraftKings');
  const mine = group([dk, fd], events, {stake: 30, build});
  assert.equal(mine[0].book, 'DraftKings');
  assert.equal(mine[0].preferredBook, true);
  assert.equal(mine[0].best.book, 'LowVig');
  MoonSameBet.set('');
});
