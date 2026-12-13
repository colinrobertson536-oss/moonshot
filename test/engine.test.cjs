const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine.js');
const { search } = globalThis.MoonEngine;
const event = (id, odds, outcomes = ['Left', 'Right']) => ({ id, outcomes, odds });
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(b)), a + ' != ' + b);
const key = ticket => JSON.stringify(ticket.legs);

test('price the entire ticket separately at each book and exclude incomplete books', () => {
  const rows = [
    event('a', { East: [3, 1.4], West: [2.6, 1.5], Solo: [4.1, 1.28] }),
    event('b', { East: [1.6, 2.4], West: [1.45, 2.9], Invalid: [1.1, NaN] })
  ];
  const r = search(rows, { stake: 30, target: 200 });
  const ticket = r.peak;
  assert.equal(ticket.book, 'West');
  assert.deepEqual(ticket.legs, [{ id: 'a', index: 0 }, { id: 'b', index: 1 }]);
  assert.deepEqual(ticket.returns, { East: 30 * 3 * 2.4, West: 30 * 2.6 * 2.9 });
  assert.equal(ticket.gross, ticket.returns.West);
  assert.equal(r.chance.length, 1);
  assert.deepEqual(r.stats, { approximate: false, evaluated: 8 });
  const pA = (1.4 / 4.4 + 1.5 / 4.1 + 1.28 / 5.38) / 3;
  const pB = (1.6 / 4 + 1.45 / 4.35) / 2;
  close(ticket.probability, pA * pB);
  close(ticket.ev, ticket.gross * pA * pB - 30);
  const eastOnly = search(rows, { stake: 30, books: ['East'] }).peak;
  assert.deepEqual(eastOnly.returns, { East: ticket.returns.East });
  assert.equal(eastOnly.probability, ticket.probability);
  assert.equal(search(rows, { stake: 30, books: [] }).peak, null);
  assert.equal(search(rows, { stake: 30, books: ['Solo'] }).peak, null);
});

test('include the draw and normalize the full market before combining independent games', () => {
  const rows = [
    event('football', { A: [2, 3, 4], Bad: [4, 5] }, ['Home', 'Draw', 'Away']),
    event('tennis', { A: [1.9, 1.9], Bad: [1.95, 1.95] })
  ];
  const r = search(rows, { stake: 10 });
  assert.equal(r.chance.length, 6);
  close(r.chance.reduce((sum, t) => sum + t.probability, 0), 1);
  const draw = r.chance.find(t => t.legs[0].index === 1);
  close(draw.probability, ((1 / 3) / (1 / 2 + 1 / 3 + 1 / 4)) / 2);
  close(draw.gross, 57);
  assert.ok(r.value.every(t => t.ev < 0));
  assert.ok(r.chance.every(t => t.book === 'A'));
});

test('honor caps, targets and duplicates, even without a feasible combination', () => {
  const rows = [
    event('x', { A: [2, 3] }), event('x', { A: [12, 4] }), event('y', { A: [3, 2] }),
    event('z', { A: [2, 1.6] }), event('bad', { A: [0, 1] }), null
  ];
  const r = search(rows, { stake: 10, target: 90, maxLegs: 2 });
  assert.equal(r.peak.gross, 90);
  assert.equal(r.chance.length, 1);
  const miss = search(rows, { stake: 10, target: 181, maxLegs: 3 });
  assert.equal(miss.peak.gross, 180);
  for (const metric of ['chance', 'payout', 'value']) assert.deepEqual(miss[metric], []);
  assert.equal(search([rows[0]], { stake: 5 }).peak, null);
  assert.equal(search([event(1, { A: [2, 3] }), event(2, { B: [2, 3] })], { stake: 5 }).peak, null);
  for (const input of [{ stake: 0 }, { stake: 1, target: -10 }, { stake: Infinity },
    { stake: 30, maxLegs: 13 }, { stake: 30, maxLegs: 1.5 }]) {
    assert.throws(() => search(rows, input), RangeError);
  }
});

test('exact top-ten rankings agree with an independent enumeration of a multi-book slate', () => {
  const rows = Array.from({ length: 7 }, (_, i) => event(i, {
    One: [1.3 + i * 0.08, 3.8 - i * 0.25],
    Two: [1.32 + i * 0.06, 3.76 - i * 0.23],
    ...(i % 3 ? { Three: [1.29 + i * 0.07, 3.58 - i * 0.18] } : {})
  }));
  const expected = [];
  for (let code = 0; code < 3 ** rows.length; code++) {
    const legs = [];
    let probability = 1;
    for (let i = 0; i < rows.length; i++) {
      const index = Math.floor(code / 3 ** i) % 3;
      if (index === 2) continue;
      const quotes = Object.values(rows[i].odds);
      probability *= quotes.reduce((sum, x) => sum + x[1 - index] / (x[0] + x[1]), 0) / quotes.length;
      legs.push({ id: i, index });
    }
    if (legs.length < 2 || legs.length > 5) continue;
    const gross = Math.max(...['One', 'Two', 'Three'].map(book =>
      legs.reduce((price, leg) => price * (rows[leg.id].odds[book]?.[leg.index] || 0), 15)));
    if (gross >= 450) expected.push({ gross, legs, probability, ev: probability * gross - 15 });
  }
  const r = search(rows, { stake: 15, target: 450, maxLegs: 5 });
  assert.equal(r.stats.approximate, false);
  for (const [category, metric] of [['chance', 'probability'], ['value', 'ev'], ['payout', 'gross']]) {
    expected.sort((a, b) => b[metric] - a[metric]);
    assert.equal(r[category].length, 10);
    assert.equal(new Set(r[category].map(key)).size, 10);
    r[category].forEach((ticket, i) => {
      close(ticket[metric], expected[i][metric]);
      assert.deepEqual(ticket.legs, expected[i].legs);
    });
  }
});

test('nine events including two three-way markets run exhaustively', () => {
  const rows = Array.from({ length: 9 }, (_, i) => i < 2
    ? event(i, { A: [2, 3, 4] }, ['Left', 'Draw', 'Right']) : event(i, { A: [1.8, 2.1] }));
  const result = search(rows, { stake: 30, maxLegs: 9, target: 14000 });
  assert.deepEqual(result.stats, { approximate: false, evaluated: 4 ** 2 * 3 ** 7 - 1 - 2 * 3 - 7 * 2 });
});

test('bounded mode retains exact maximum gross and distinct, valid picks on a 200-event slate', () => {
  const rows = Array.from({ length: 200 }, (_, i) => event(i, {
    A: [1.4, 2.1 + i / 100], B: [2.3 + i / 100, 1.3]
  }));
  const r = search(rows, { stake: 30, target: 14000, maxLegs: 12 });
  assert.equal(r.stats.approximate, true);
  assert.equal(r.peak.book, 'B');
  close(r.peak.gross, rows.slice(-12).reduce((v, row) => v * row.odds.B[0], 30));
  assert.deepEqual(r.peak, r.payout[0]);
  for (const list of [r.chance, r.payout, r.value]) {
    assert.equal(new Set(list.map(key)).size, 10);
    for (const ticket of list) {
      assert.ok(ticket.gross >= 14000 && ticket.legs.length <= 12);
      assert.equal(new Set(ticket.legs.map(leg => leg.id)).size, ticket.legs.length);
      close(ticket.gross, ticket.legs.reduce((v, leg) => v * rows[leg.id].odds[ticket.book][leg.index], 30));
    }
  }
});
