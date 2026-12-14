const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine.js');
const { search } = globalThis.MoonEngine;
const event = (id, odds, outcomes = ['Left', 'Right']) => ({ id, outcomes, odds });
const close = (a, b) => assert.ok(Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(b)), a + ' != ' + b);
const key = ticket => JSON.stringify(ticket.legs);

test('same-day searches split at local midnight, ranking tickets from every date together', () => {
  const at = (id, day, hour, price) => ({
    ...event(id, { A: [price, 1.25] }),
    start: new Date(2027, 0, day, hour, 15).toISOString()
  });
  const rows = [at('a', 16, 0, 3), at('b', 17, 0, 6), at('c', 16, 23, 5), at('d', 17, 23, 2)];
  rows[2].start = Date.parse(rows[2].start);
  const options = {stake: 10, maxLegs: 2, nearGoal: 120, sameDay: true};
  const result = search(rows, options);
  assert.equal(result.peak.gross, 150);
  assert.equal(result.near[0].gross, 120);
  assert.deepEqual(result.stats, {approximate:false, evaluated:8, truncated:false});
  for (const ranking of ['payout','chance','value','near']) {
    assert.equal(result[ranking].length, 8);
    for (const t of result[ranking]) assert.ok(['ac','bd'].includes(t.legs.map(l=>l.id).join('')));
    assert.deepEqual(search(rows, {...options,limit:2})[ranking], result[ranking].slice(0,2));
  }
  assert.ok(search(rows, {...options,limit:4}).stats.truncated);
  assert.equal(search(rows, {...options,sameDay:false}).peak.gross, 300);
});

test('same-day mode ignores invalid dates and deduplicates ids across dates before matching groups', () => {
  const at = (id, start, group, odds={A:[2,2]}) => ({...event(id, odds), start, group});
  const day1 = new Date(2027, 0, 16, 12).getTime();
  const day2 = new Date(2027, 0, 17, 12).getTime();
  const rows = [at('a',day1,'mma'),at('a',day2,'mma'),at('b',day2,'hoops'),
    at('c',undefined,'mma'),at('d',null,'hoops'),at('e','not a date','hoops'),at('f',NaN,'mma')];
  const opts = {stake:30, sameDay:true, requiredGroups:['mma','hoops']};
  assert.equal(search(rows,opts).peak,null);
  assert.equal(search(rows,{stake:30,sameDay:true,minLegs:1}).payout.length,4);
  rows.push(at('g',day1,'hoops',{B:[2,2]}));
  assert.equal(search(rows,opts).peak,null);
  rows.push(at('h',day1,'mma',{B:[2,2]}));
  assert.equal(search(rows,opts).peak.book,'B');
  assert.equal(search(rows,{...opts,books:['A']}).peak,null);
  assert.equal(search(rows,{...opts,minChance:0.26}).peak,null);
  assert.equal(search(rows,{...opts,stake:5000}).peak.gross,20000);
  assert.equal(search(rows,{...opts,stake:5001}).peak,null);
});

test('same-day mode also isolates approximate searches and keeps later exact tickets', () => {
  const rows = Array.from({length:65}, (_,i)=>({
    ...event(i,{A:[2,2]}), start: new Date(2027,0,16,12).getTime()
  }));
  for(const id of [65,66])rows.push({...event(id,{A:[10,1.1]}),start:new Date(2027,0,17,12).getTime()});
  const result = search(rows,{stake:30,sameDay:true,nearGoal:3000,limit:10});
  assert.ok(result.stats.approximate && result.stats.truncated);
  assert.equal(result.near[0].gross,3000);
  for(const ticket of [...result.near,...result.value,...result.chance,...result.payout]){
    assert.equal(new Set(ticket.legs.map(leg=>rows[leg.id].start)).size,1);
  }
});

test('allow exact gross cap despite binary price multiplication roundoff', () => {
  const rows = [1.6, 1.25, 31.25, 12.5].map((n, i) => event(i, { A: [n, 1.1] }));
  const ticket = search(rows, { stake: 25.6, minLegs: 4 }).peak;
  assert.equal(ticket.gross, 20000);
  assert.equal(ticket.returns.A, 20000);
  rows[3].odds.A[0] += 0.00001;
  assert.ok(search(rows, { stake: 25.6, minLegs: 4 }).peak.gross < 20000);
});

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
    if (gross <= 20000) expected.push({ gross, legs, probability, ev: probability * gross - 15 });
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
  const result = search(rows, { stake: 1, maxLegs: 9 });
  assert.deepEqual(result.stats, { approximate: false, evaluated: 4 ** 2 * 3 ** 7 - 1 - 2 * 3 - 7 * 2, truncated: true });
});

test('reject an over-cap best price before truncating every ranking, even when another book is below', () => {
  const rows = [event('a', { A: [5, 4], B: [5, 4] }), event('b', { A: [5, 4], B: [3, 2] })];
  const options = { stake: 1000, nearGoal: 15000, limit: 1, maxLegs: 2 };
  const ranked = search(rows, options);
  // 5 × 5 at A exceeds the ceiling, even though B quotes exactly $15,000.
  assert.equal(ranked.peak.gross, 20000);
  assert.equal(ranked.near[0].gross, 16000);
  for (const list of [ranked.near, ranked.payout, ranked.chance, ranked.value]) {
    assert.equal(list.length, 1);
    assert.ok(list[0].gross <= 20000);
    assert.ok(Object.values(list[0].returns).every(amount => amount <= 20000));
    assert.ok(list[0].legs.some(leg => leg.index === 1));
  }
  const onlyB = search(rows, { ...options, books: ['B'] });
  assert.equal(onlyB.peak.gross, 15000);
  assert.deepEqual(onlyB.near[0].returns, { B: 15000 });
  assert.deepEqual(search(rows, { ...options, nearGoal: null }).near, []);
  assert.equal(search(rows, { ...options, stake: 20000 }).peak, null);
  assert.equal(search(rows, { ...options, stake: 2000 }).peak, null);
});

test('an overpriced partial quote drops out when its book lacks a later event', () => {
  const rows = [
    { ...event(1, { A: [301, 1.1], B: [50, 1.15] }), group: 'early' },
    { ...event(2, { B: [3, 1.4] }), group: 'late' },
    { ...event(3, { A: [1.5, 2] }), group: 'late' }
  ];
  const r = search(rows, { stake: 100, requiredGroups: ['early', 'late'], nearGoal: 15000, maxLegs: 2 });
  assert.deepEqual(r.near[0].legs, [{ id: 1, index: 0 }, { id: 2, index: 0 }]);
  assert.deepEqual(r.near[0].returns, { B: 15000 });
});

test('nearest ranks the best whole-ticket price by distance, breaking ties by probability', () => {
  const rows = [event(1, { A: [14, 1.05], B: [12, 1.05] }), event(2, { A: [15, 1.01], B: [16, 1.01] })];
  const r = search(rows, { stake: 1000, minLegs: 1, maxLegs: 1, nearGoal: 15000 });
  assert.deepEqual(r.near.slice(0, 2).map(t => t.gross), [14000, 16000]);
  assert.ok(r.near[0].probability > r.near[1].probability);
  assert.equal(r.payout[0].book, 'B');
});

test('missing groups, insufficient slots, disjoint books and invalid inputs cannot yield mixed tickets', () => {
  const rows = [
    { ...event('a', { A: [2, 2] }), group: 'football' },
    { ...event('b', { B: [2, 2] }), group: 'soccer' }
  ];
  const opt = { stake: 30, requiredGroups: ['football', 'soccer'], minLegs: 1, nearGoal: 15000 };
  const common = [...rows, { ...event('c', { A: [2, 2] }), group: 'soccer' }];
  for (const r of [search(rows, opt), search(common, { ...opt, maxLegs: 1 }),
    search(common, { ...opt, requiredGroups: ['missing'] }), search(common, { ...opt, minChance: 0.3 })]) {
    assert.equal(r.peak, null);
    assert.deepEqual([r.payout, r.chance, r.value, r.near], [[], [], [], []]);
    assert.equal(r.stats.approximate, false);
  }
  for (const requiredGroups of [['x', 'x'], [1], [null], [' '], 'football', Array.from({ length: 13 }, (_, i) => String(i))]) {
    assert.throws(() => search(rows, { ...opt, requiredGroups }), RangeError);
  }
  for (const nearGoal of [NaN, Infinity, '15000', -1, 0]) {
    assert.throws(() => search(rows, { ...opt, nearGoal }), RangeError);
  }
});

test('brute-force check of mixed groups, optional events, three-way lines, missing books, caps and goal', () => {
  const rows = Array.from({ length: 7 }, (_, id) => ({
    ...event(id, {
      One: [1.27 + id * 0.08, 4.11 - id * 0.25],
      Two: [1.31 + id * 0.06, 3.74 - id * 0.23],
      ...(id % 3 ? { Three: [1.4 + id * 0.07, 3.63 - id * 0.18] } : {})
    }), group: ['basketball', 'football', 'other'][id % 3]
  }));
  rows[4] = { ...event(4, { One: [3.51, 3.33, 2.18], Three: [3.49, 3.04, 2.37] },
    ['Home', 'Away', 'Draw']), group: 'soccer' };
  const groups = ['basketball', 'football', 'soccer'];
  const expected = [], stake = 280, nearGoal = 15000;
  function visit(i, legs, probability) {
    if (i < rows.length) {
      visit(i + 1, legs, probability);
      const quotes = Object.values(rows[i].odds);
      for (let j = 0; j < rows[i].outcomes.length; j++) {
        const estimate = quotes.map(prices => (1 / prices[j]) / prices.reduce((s, v) => s + 1 / v, 0));
        const p = estimate.reduce((s, v) => s + v, 0) / quotes.length;
        visit(i + 1, [...legs, { id: i, index: j }], probability * p);
      }
      return;
    }
    if (legs.length > 6 || probability < 0.001 || !groups.every(g => legs.some(l => rows[l.id].group === g))) return;
    const gross = Math.max(...['One', 'Two', 'Three'].map(name =>
      legs.reduce((v, l) => v * (rows[l.id].odds[name]?.[l.index] || 0), stake)));
    if (gross && gross <= 20000) expected.push({ legs, probability, gross, expected: gross * probability });
  }
  visit(0, [], 1);
  assert.ok(expected.length > 100);
  for (const limit of [1, 10, 100, 1000]) {
    const r = search(rows, { stake, minChance: 0.001, requiredGroups: groups, limit, nearGoal, maxLegs: 6 });
    assert.equal(r.stats.approximate, false);
    assert.equal(r.stats.truncated, expected.length > limit);
    for (const [category, metric] of [['chance','probability'],['payout','gross'],['near','gap'],['value','expected']]) {
      expected.sort((a,b) => metric === 'gap'
        ? Math.abs(a.gross - nearGoal) - Math.abs(b.gross - nearGoal) || b.probability - a.probability
        : b[metric] - a[metric] || b.gross - a.gross || b.probability - a.probability);
      assert.deepEqual(r[category].map(key), expected.slice(0, limit).map(key));
      r[category].forEach((t, i) => close(t.gross, expected[i].gross));
    }
  }
});

test('bounded mixed search preserves a rare required group at the very end and excludes higher quotes', () => {
  const rows = Array.from({ length: 350 }, (_, i) => ({
    ...event(i, { A: [1.4 + (i % 15) * 0.01, 3 + (i % 37) * 0.015], B: [1.38, 3.12 + (i % 17) * 0.03] }),
    group: i % 2 ? 'football' : 'basketball'
  }));
  rows.push({ ...event(350, { A: [2, 1.9], B: [2.1, 1.8] }), group: 'rare' });
  const requiredGroups = ['football', 'rare', 'basketball'];
  const r = search(rows, { stake: 30, minChance: 0.001, requiredGroups, nearGoal: 15000, limit: 100 });
  assert.ok(r.stats.approximate && r.stats.truncated);
  assert.ok(Math.abs(r.near[0].gross - 15000) < 100);
  for (const list of [r.payout, r.chance, r.value, r.near]) {
    assert.equal(new Set(list.map(key)).size, 100);
    for (const t of list) {
      assert.ok(t.probability >= 0.001 && t.gross <= 20000);
      assert.ok(requiredGroups.every(group => t.legs.some(l => rows[l.id].group === group)));
      for (const name of ['A', 'B']) {
        const quote = t.legs.reduce((v, l) => v * rows[l.id].odds[name][l.index], 30);
        assert.ok(quote <= 20000);
        assert.equal(t.returns[name], quote);
      }
      assert.equal(t.gross, Math.max(...Object.values(t.returns)));
    }
  }
});

test('all twelve required group bits are enforced in bounded mode', () => {
  const requiredGroups = Array.from({ length: 12 }, (_, i) => 'group' + i);
  const rows = Array.from({ length: 120 }, (_, i) => ({
    ...event(i, { A: [1.15, 6.7] }), group: requiredGroups[i % 12]
  }));
  const r = search(rows, { stake: 30, maxLegs: 12, minChance: 0.1, requiredGroups });
  assert.ok(r.stats.approximate);
  assert.equal(r.peak.legs.length, 12);
  assert.equal(new Set(r.peak.legs.map(l => rows[l.id].group)).size, 12);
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
