'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/pricing.js');
require('../src/stake.js');
require('../src/schedule.js');
require('../src/degen.js');
const {nights, search, nightOf} = MoonDegen;
const now = new Date(2026, 11, 26, 15).getTime();
const game = (id, sport, odds, hours) => ({
  id, sport, league:sport + ' league', outcomes:['A ' + id, 'B ' + id], title:'A ' + id + ' vs B ' + id,
  start:new Date(now + hours * 3600000).toISOString(), odds
});
const books = (a, b) => ({DK:[a, b], FD:[a - .02, b - .3], MGM:[a - .01, b - .2]});
const board = [
  game('f1', 'Football', books(1.4, 3.1), 2), game('f2', 'Football', books(1.8, 2.05), 5),
  game('b1', 'Basketball', books(1.25, 4.2), 4), game('b2', 'Basketball', books(2.2, 1.7), 6),
  game('m1', 'MMA', books(1.6, 2.4), 7), game('late', 'Football', books(1.5, 2.6), 34)
];

test('a night runs 6 AM to 6 AM and needs two sports', () => {
  assert.equal(nightOf(new Date(2026, 11, 27, 1).getTime()), '2026-12-26');
  const list = nights(board, now);
  assert.equal(list.length, 1);
  assert.equal(list[0].key, '2026-12-26');
  assert.deepEqual(list[0].sports, ['Basketball', 'Football', 'MMA']);
});

test('max payout tickets mix sports at one book, inside the chance floor and cap', () => {
  const list = search(board, {night:'2026-12-26', stake:30, now, floor:1 / 200});
  assert.ok(list.length > 3);
  for (const t of list) {
    assert.ok(new Set(t.rows.map(r => r.sport)).size >= 2);
    assert.ok(t.probability >= 1 / 200 - 1e-12);
    assert.ok(t.gross <= 20000 + 1e-9);
    assert.ok(t.rows.every(r => r.event.id !== 'late'));
    assert.ok(Math.abs(t.gross - 30 * t.rows.reduce((m, r) => m * r.decimal, 1)) < 1e-6);
  }
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].multiple >= list[i].multiple - 1e-9);
  // DK pays the most on every side, so it wins every ticket. A best line is a
  // leg that beats every other book's price by more than 2%.
  assert.ok(list.every(t => t.book === 'DK' && t.standouts.every(r => r.decimal > r.bestOther * 1.02)));
  assert.ok(list.every(t => t.rows.filter(r => !t.standouts.includes(r)).every(r => r.decimal <= r.bestOther * 1.02)));
  assert.ok(list.some(t => t.standouts.length));
});

test('book filter, value sort and a tight floor behave', () => {
  const fd = search(board, {night:'2026-12-26', stake:30, now, books:['FD']});
  assert.ok(fd.length && fd.every(t => t.book === 'FD' && t.standouts.length === 0));
  const value = search(board, {night:'2026-12-26', stake:30, now, sort:'value'});
  for (let i = 1; i < value.length; i++) assert.ok(value[i - 1].probability * value[i - 1].multiple >= value[i].probability * value[i].multiple - 1e-9);
  const tight = search(board, {night:'2026-12-26', stake:30, now, floor:1 / 50});
  assert.ok(tight.every(t => t.probability >= 1 / 50 - 1e-12));
  assert.deepEqual(search(board.filter(e => e.sport === 'Football'), {night:'2026-12-26', stake:30, now}), []);
});
