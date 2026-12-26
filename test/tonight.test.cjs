'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/pricing.js');
require('../src/stake.js');
require('../src/schedule.js');
require('../src/tonight.js');
const {picks, parlay, windowEnd, confidence} = MoonTonight;
const now = new Date(2026, 11, 26, 19).getTime();
const game = (id, odds, hours = 1) => ({
  id, odds, outcomes:['Alpha ' + id, 'Beta ' + id], league:'NFL', sport:'American Football',
  title:'Alpha ' + id + ' vs Beta ' + id, start:new Date(now + hours * 3600000).toISOString()
});
const strong = {A:[1.25, 4.4], B:[1.24, 4.5], C:[1.26, 4.2]};

test('tonight runs to 6 AM local and rolls to the next morning', () => {
  assert.equal(windowEnd(now), new Date(2026, 11, 27, 6).getTime());
  const early = new Date(2026, 11, 27, 2).getTime();
  assert.equal(windowEnd(early), new Date(2026, 11, 27, 6).getTime());
});

test('each game yields its favorite with a market chance and never a stronger claim', () => {
  const {rows, scope} = picks([game('a', strong), game('b', {A:[1.5, 2.7], B:[1.52, 2.65]})], {now});
  assert.equal(scope, 'tonight');
  assert.equal(rows.length, 2);
  const [top, next] = rows;
  assert.equal(top.event.id, 'a');
  assert.equal(top.index, 0);
  assert.equal(top.confidence.tier, 'high');
  assert.ok(top.probability > .75 && top.probability < .8);
  assert.equal(top.book, 'C');
  assert.equal(top.missEvery, Math.round(1 / (1 - top.probability)));
  assert.equal(next.confidence.tier, 'medium');
  assert.ok(top.why.length >= 2);
});

test('started games, completed games and later games are excluded tonight', () => {
  const later = game('late', strong, 20);
  const started = game('old', strong, -1);
  const done = {...game('done', strong), completed:true};
  const {rows, scope} = picks([later, started, done], {now});
  assert.equal(scope, 'next24');
  assert.deepEqual(rows.map(r => r.event.id), ['late']);
  assert.equal(picks([], {now}).scope, 'none');
});

test('one book or a wide spread cannot be high confidence', () => {
  assert.equal(confidence(.9, 1, 0).tier, 'low');
  assert.equal(confidence(.9, 4, .1).tier, 'medium');
  assert.equal(confidence(.55, 4, .01).tier, 'low');
});

test('the parlay multiplies leg chances at one common book', () => {
  const events = [game('a', strong), game('b', strong, 2), game('c', {Z:[1.3, 3.6]}, 3)];
  const {rows} = picks(events, {now});
  const t = parlay(events, rows, 3, {stake:30});
  // Game c is only at book Z, so no single book quotes all three legs.
  assert.equal(t.rows.length, 2);
  assert.equal(t.book, 'C');
  assert.ok(Math.abs(t.probability - rows[0].probability * rows[1].probability) < 1e-12);
  assert.ok(Math.abs(t.gross - 30 * 1.26 * 1.26) < 1e-9);
  assert.equal(parlay(events, rows.slice(0, 1), 3, {stake:30}), null);
});

test('tickets pay 10x to 50x at one book, ranked by market hit chance', () => {
  const events = Array.from({length:8}, (_, i) => game('g' + i, {A:[1.5, 2.7], B:[1.52, 2.65], C:[1.48, 2.75]}, 1 + i / 4));
  const list = MoonTonight.tickets(events, {now, stake:30});
  assert.ok(list.length > 5);
  for (const t of list) {
    assert.ok(t.multiple >= 10 - 1e-9 && t.multiple <= 50 + 1e-9, 'multiple ' + t.multiple);
    assert.equal(t.legs.length, t.rows.length);
    assert.ok(t.rows.every(r => Math.abs(r.decimal - events.find(e => e.id === r.event.id).odds[t.book][r.index]) < 1e-12));
    const product = t.rows.reduce((p, r) => p * r.probability, 1);
    assert.ok(Math.abs(product - t.probability) < 1e-12);
    assert.ok(Math.abs(t.gross - 30 * t.multiple) < 1e-9);
    assert.ok(t.why.length === 3);
  }
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].probability >= list[i].probability);
  assert.deepEqual(MoonTonight.tickets(events, {now, stake:30, books:['Nope']}), []);
  assert.deepEqual(MoonTonight.tickets([game('x', strong)], {now, stake:30}), []);
});

test('the search reaches the 35-50x range when the board allows it', () => {
  const events = Array.from({length:8}, (_, i) => game('h' + i, {A:[1.5, 2.7], B:[1.52, 2.65], C:[1.48, 2.75]}, 1 + i / 4));
  const list = MoonTonight.tickets(events, {now, stake:30});
  assert.ok(list.some(t => t.multiple >= 35), 'no 35x+ ticket');
  assert.ok(list.some(t => t.multiple < 20));
});

test('beats the market keeps only tickets paying above the consensus chance', () => {
  // Book C pays a little more than the others on every game.
  const events = Array.from({length:6}, (_, i) => game('v' + i, {A:[1.45, 2.6], B:[1.46, 2.58], C:[1.6, 2.9]}, 1 + i / 4));
  const all = MoonTonight.tickets(events, {now, stake:30});
  const edge = MoonTonight.tickets(events, {now, stake:30, positive:true});
  assert.ok(edge.length > 0 && edge.length <= all.length);
  for (const t of edge) { assert.ok(t.ev > 0); assert.equal(t.book, 'C'); }
  const fair = Array.from({length:6}, (_, i) => game('f' + i, {A:[1.45, 2.6], B:[1.45, 2.6]}, 1 + i / 4));
  assert.deepEqual(MoonTonight.tickets(fair, {now, stake:30, positive:true}), []);
});
