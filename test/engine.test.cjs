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
  const r = search(rows, { stake: 30 });
  const ticket = r.peak;
  assert.equal(ticket.book, 'West');
  assert.deepEqual(ticket.legs, [{ id: 'a', index: 0 }, { id: 'b', index: 1 }]);
  assert.deepEqual(ticket.returns, { East: 30 * 3 * 2.4, West: 30 * 2.6 * 2.9 });
  assert.equal(ticket.gross, ticket.returns.West);
  assert.equal(r.chance.length, 4);
  assert.deepEqual(r.stats, { approximate: false, evaluated: 8, truncated: false });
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

test('honor caps, probability floors and duplicates, including empty results', () => {
  const rows = [
    event('x', { A: [2, 3] }), event('x', { A: [12, 4] }), event('y', { A: [3, 2] }),
    event('z', { A: [2, 1.6] }), event('bad', { A: [0, 1] }), null
  ];
  const r = search(rows, { stake: 10, minChance: 0.35, maxLegs: 2 });
  assert.equal(r.peak.gross, 40);
  assert.equal(r.chance.length, 1);
  const miss = search(rows, { stake: 10, minChance: 0.40, maxLegs: 3 });
  assert.equal(miss.peak, null);
  assert.deepEqual(miss.stats, { approximate: false, evaluated: 0, truncated: false });
  for (const metric of ['chance', 'payout', 'value']) assert.deepEqual(miss[metric], []);
  assert.equal(search([rows[0]], { stake: 5 }).peak, null);
  assert.equal(search([event(1, { A: [2, 3] }), event(2, { B: [2, 3] })], { stake: 5 }).peak, null);
  for (const input of [{ stake: 0 }, { stake: 1, minChance: -0.1 }, { stake: Infinity },
    { stake: 30, minChance: 1.1 }, { stake: 30, minChance: NaN }, { stake: 30, minLegs: 0 },
    { stake: 30, minLegs: 3, maxLegs: 2 }, { stake: 30, minLegs: 1.5 },
    { stake: 30, limit: 0 }, { stake: 30, limit: 1.5 }, { stake: 30, limit: 1001 },
    { stake: 30, maxLegs: 13 }, { stake: 30, maxLegs: 1.5 }]) {
    assert.throws(() => search(rows, input), RangeError);
  }
});

test('the probability floor is inclusive on singles and multi-event tickets', () => {
  const rows = [event('one', { A: [2, 2], B: [1.9, 1.9] }), event('two', { A: [2, 2] })];
  const singles = search(rows, { stake: 30, minChance: 0.5, minLegs: 1, maxLegs: 1 });
  assert.equal(singles.payout.length, 4);
  assert.equal(singles.stats.truncated, false);
  assert.ok(singles.payout.every(t => t.legs.length === 1 && t.probability === 0.5 && t.gross === 60));
  const both = search(rows, { stake: 30, minChance: 0.25, minLegs: 1, limit: 8 });
  assert.equal(both.payout.length, 8);
  assert.equal(both.stats.truncated, false);
  assert.equal(both.peak.gross, 120);
  assert.equal(both.peak.probability, 0.25);
  assert.equal(both.chance[0].probability, 0.5);
  assert.equal(search(rows, { stake: 30, minChance: 0.250001 }).peak, null);
  assert.equal(search(rows, { stake: 30, minChance: 1, minLegs: 1 }).peak, null);
  assert.equal(search(rows, { stake: 30, minLegs: 1, limit: 7 }).stats.truncated, true);
});

test('probability pruning permits exhaustive searches even on a long slate', () => {
  const rows = Array.from({ length: 200 }, (_, i) => event(i, { A: [1.5, 3] }));
  const r = search(rows, { stake: 30, minChance: 0.5, minLegs: 1, maxLegs: 12, limit: 1000 });
  assert.deepEqual(r.stats, { approximate: false, evaluated: 200, truncated: false });
  assert.equal(r.payout.length, 200);
  assert.ok(r.payout.every(t => t.gross === 45 && t.legs.length === 1));
});

test('exact rankings agree with brute force at multiple floors, leg counts and page sizes', () => {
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
    if (!legs.length) continue;
    const gross = Math.max(...['One', 'Two', 'Three'].map(book =>
      legs.reduce((price, leg) => price * (rows[leg.id].odds[book]?.[leg.index] || 0), 15)));
    expected.push({ gross, legs, probability, ev: probability * gross - 15 });
  }
  for (const [minChance, minLegs, maxLegs, limit] of [
    [0.5, 1, 4, 1], [0.23, 1, 6, 12], [0.07, 2, 5, 100],
    [0.01, 3, 7, 1000], [0, 1, 7, 1000], [0.99, 2, 3, 10]
  ]) {
    const selected = expected.filter(t => t.probability >= minChance && t.legs.length >= minLegs && t.legs.length <= maxLegs);
    const r = search(rows, { stake: 15, minChance, minLegs, maxLegs, limit });
    assert.equal(r.stats.approximate, false);
    assert.equal(r.stats.truncated, selected.length > limit);
    assert.equal(r.peak, r.payout[0] || null);
    for (const [category, metric] of [['chance', 'probability'], ['value', 'ev'], ['payout', 'gross']]) {
      selected.sort((a, b) => b[metric] - a[metric] || b.gross - a.gross || b.probability - a.probability);
      assert.equal(r[category].length, Math.min(limit, selected.length));
      assert.equal(new Set(r[category].map(key)).size, r[category].length);
      r[category].forEach((ticket, i) => {
        assert.ok(ticket.probability >= minChance);
        close(ticket[metric], selected[i][metric]);
        close(ticket.gross, selected[i].gross);
        assert.deepEqual(ticket.legs, selected[i].legs);
      });
    }
  }
});

test('nine events including two three-way markets run exhaustively', () => {
  const rows = Array.from({ length: 9 }, (_, i) => i < 2
    ? event(i, { A: [2, 3, 4] }, ['Left', 'Draw', 'Right']) : event(i, { A: [1.8, 2.1] }));
  const result = search(rows, { stake: 30, maxLegs: 9 });
  assert.deepEqual(result.stats, { approximate: false, evaluated: 4 ** 2 * 3 ** 7 - 1 - 2 * 3 - 7 * 2, truncated: true });
});

test('bounded mode keeps 1,000 distinct, qualifying tickets and reprices their best available book', () => {
  const rows = Array.from({ length: 200 }, (_, i) => event(i, {
    A: [1.4, 2.1 + i / 100], B: [2.3 + i / 100, 1.3]
  }));
  const r = search(rows, { stake: 30, minChance: 0.075, minLegs: 2, maxLegs: 12, limit: 1000 });
  assert.equal(r.stats.approximate, true);
  assert.equal(r.stats.truncated, true);
  assert.deepEqual(r.peak, r.payout[0]);
  for (const [list, metric] of [[r.chance, 'probability'], [r.payout, 'gross'], [r.value, 'ev']]) {
    assert.equal(new Set(list.map(key)).size, 1000);
    for (const [i, ticket] of list.entries()) {
      if (i) assert.ok(list[i - 1][metric] >= ticket[metric]);
      assert.ok(ticket.probability >= 0.075 && ticket.legs.length >= 2 && ticket.legs.length <= 12);
      assert.equal(new Set(ticket.legs.map(leg => leg.id)).size, ticket.legs.length);
      for (const book of ['A', 'B']) {
        close(ticket.returns[book], ticket.legs.reduce((v, leg) => v * rows[leg.id].odds[book][leg.index], 30));
      }
      assert.equal(ticket.gross, Math.max(ticket.returns.A, ticket.returns.B));
      assert.equal(ticket.returns[ticket.book], ticket.gross);
    }
  }
});
