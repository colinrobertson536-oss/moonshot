const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/pricing.js');
require('../src/engine.js');
const { quote, suggestions, hedge, scenarios } = MoonPricing;

test('tiny probabilities are readable as frequencies and retain the percent conversion',()=>{
  assert.equal(MoonPricing.percent(2.06e-6/100),'≈ 1 in 48.5M');
  assert.equal(MoonPricing.percent(0.0001),'0.01%');
  assert.equal(MoonPricing.percent(.75),'75%');
  assert.equal(MoonPricing.percent(0),'0%');
  assert.equal(MoonPricing.percent(1),'100%');
});

test('market favorite uses normalized prices, including picks with plus odds and tied markets',()=>{
  const event=row('e',{A:[2.5,3.1,3.3],B:[2.3,3.3,3.4]},1,['A','B','Draw']);
  assert.equal(MoonPricing.side(event,0).label,'Favorite');
  assert.equal(MoonPricing.side(event,1).label,'Underdog');
  assert.equal(MoonPricing.side(event,2).label,'Draw');
  assert.equal(MoonPricing.side(row('e',{A:[1.91,1.91]}),1).label,'Even matchup');
  assert.equal(MoonPricing.side(row('e',{A:[1.45,2.87],B:[2.85,1.45],C:[2.78,1.48]}),1).favorite,true);
});
const now = Date.UTC(2026, 1, 18, 9);
const row = (id, odds, delay = 3600000, outcomes = ['A', 'B']) =>
  ({ id, odds, start: new Date(now + delay).toISOString(), outcomes });
const pick = (id, index = 0) => ({ id, index });
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-9, value + ' != ' + expected);

test('one full ticket per book, no-vig probabilities and source ranges match the search engine', () => {
  const rows = [
    row('a', { East: [3, 1.4], West: [2.6, 1.5], Third: [2.7, 1.45] }),
    row('b', { East: [1.6, 2.4], West: [1.45, 2.9] })
  ];
  const legs = [pick('a'), pick('b', 1)];
  const t = quote(rows, legs, 30);
  const { low, high, minSources, ...core } = t;
  assert.deepEqual(core, MoonEngine.search(rows, { stake: 30 }).peak);
  assert.equal(minSources, 2);
  close(low, (1.4 / 4.4) * (1.45 / 4.35));
  close(high, (1.5 / 4.1) * (1.6 / 4));
  const one = quote(rows, legs, 30, ['East']);
  assert.equal(one.book, 'East');
  assert.equal(one.probability, t.probability);
  close(one.gross, 30 * 3 * 2.4);
  assert.throws(() => quote(rows, legs, 30, ['Third']), /No selected/);
  assert.throws(() => quote(rows, [pick('a'), pick('a', 1)], 30), /one outcome/);
  assert.throws(() => quote(rows, [pick('b', 2)], 30), /complete market/);
  assert.throws(() => quote(rows, [], 30));
  assert.throws(() => quote(rows, [pick('a')], 0));
});

test('a single draw is priced, but a three-way winner has no single opposite line', () => {
  const soccer = row('s', { East: [2, 3, 4], Missing: [1.9, 2] }, 1000, ['A', 'B', 'Draw']);
  const ticket = quote([soccer], [pick('s', 2)], 30);
  close(ticket.probability, 0.25 / (0.5 + 1 / 3 + 0.25));
  assert.equal(ticket.gross, 120);
  assert.equal(ticket.minSources, 1);
  assert.equal(hedge([soccer], ticket.legs, 30, ticket.gross), null);
  const mixed = hedge([soccer, row('b', { West: [2, 2] })], [pick('s'), pick('b')], 30, 120);
  assert.ok(mixed.partial && mixed.drawRisk);
  assert.equal(mixed.id, 'b');
});

test('high probability filter requires positive modeled EV and two supporting references', () => {
  const offers = { Offer: [1.34, 3.8], Ref1: [1.2, 5.4], Ref2: [1.22, 5.2] };
  const t = suggestions([row('a', offers)], ['Offer'], 30, now);
  assert.ok(t.qualified.probability >= 0.75 && t.qualified.ev > 0);
  assert.equal(t.qualified.referenceCount, 2);
  close(t.qualified.referenceProbability, (5.4 / 6.6 + 5.2 / 6.42) / 2);
  close(t.qualified.referenceEV, t.qualified.referenceProbability * 30 * 1.34 - 30);
  const few = { Offer: offers.Offer, Ref1: offers.Ref1 };
  assert.equal(suggestions([row('a', few)], null, 30, now).qualified, null);
  const dissent = { ...offers, Ref3: [1.33, 3.8] };
  const s = suggestions([row('a', dissent)], ['Offer'], 30, now);
  assert.ok(s.best.probability >= 0.75 && s.best.ev > 0);
  assert.equal(s.qualified, null);
  const negative = { A: [1.1, 5], B: [1.1, 5], C: [1.1, 5] };
  const noEdge = suggestions([row('a', negative)], null, 30, now);
  assert.ok(noEdge.best.ev < 0);
  assert.equal(noEdge.qualified, null);
});

test('suggestions use upcoming 24 hours only, with one common book for the 10x return', () => {
  const events = [
    row('late', { A: [50, 1.1] }, 86400001),
    row('past', { A: [50, 1.1] }, -1),
    row('now', { A: [50, 1.1] }, 0),
    row('x', { A: [2, 1.7] }), row('y', { A: [5, 1.1] }, 86400000)
  ];
  const result = suggestions(events, ['A'], 30, now);
  assert.ok(['x', 'y'].includes(result.best.legs[0].id));
  assert.equal(result.tenfold.gross, 300);
  assert.equal(result.tenfold.legs.length, 2);
  assert.deepEqual(result.tenfold, quote(events, result.tenfold.legs, 30, ['A']));
  assert.equal(suggestions(events.slice(0, 3), ['A'], 30, now).best, null);
  assert.equal(suggestions(events, ['B'], 30, now).tenfold, null);
  const sim = suggestions(events, null, 30, now);
  assert.equal(sim.qualified, null);
  assert.ok(sim.tenfold.gross >= 270 && sim.tenfold.gross <= 330);
});

test('another $30 wager needs +100 to cover $30, and both tickets can lose', () => {
  assert.deepEqual(scenarios(30, 14000, 30, 2), {
    bothWin: 14000, firstOnly: 13940, secondOnly: 0, bothLose: -60,
    breakEvenStake: 30, breakEvenDecimal: 2
  });
  const favorite = scenarios(30, 14000, 30, 1.25);
  assert.equal(favorite.secondOnly, -22.5);
  assert.equal(favorite.breakEvenStake, 120);
  assert.equal(scenarios(30, 300, 0, 1.35).breakEvenDecimal, null);
  assert.throws(() => scenarios(30, 300, -10, 1.5));
  assert.throws(() => scenarios(30, 300, 30, 1));
});

test('opposite-side cover rounds up to cents, can erase profit, and is partial on multiple events', () => {
  const rows = [row('a', { A: [2.72, 1.52], B: [2.55, 1.57] }), row('b', { A: [1.5, 2.3] })];
  const single = hedge(rows, [pick('a')], 30, 81.6);
  assert.equal(single.book, 'B');
  assert.equal(single.index, 1);
  assert.equal(single.stake, 52.64);
  assert.ok(single.coveredNet >= 0 && single.coveredNet < 0.01);
  assert.ok((single.stake - 0.01) * (single.decimal - 1) < 30);
  close(single.winNet, -1.04);
  close(single.balancedStake, 81.6 / 1.57);
  assert.equal(single.uncoveredNet, null);
  const multi = hedge(rows, [pick('a'), pick('b')], 30, 122.4);
  assert.equal(multi.id, 'a');
  assert.ok(multi.partial);
  close(multi.uncoveredNet, -82.64);
  assert.equal(multi.balancedStake, null);
  assert.equal(hedge(rows, [pick('a')], 30, 81.6, []), null);
});

test('paper hedge honors the minimum, recomputes both outcomes and finds an eligible price under the cap', () => {
  const rows = [row('a', { High:[1.1, 700], Lower:[1.10, 8] })];
  const h = hedge(rows, [pick('a')], 30, 33, null, 30);
  assert.equal(h.book, 'Lower');
  assert.equal(h.stake, 30);
  assert.equal(h.winNet, -27);
  assert.equal(h.coveredNet, 180);
  assert.equal(hedge(rows, [pick('a')], 30, 33, ['High'], 30), null);
  assert.throws(() => hedge(rows, [pick('a')], 30, 33, null, NaN));
  assert.match(MoonPricing.capNotice(21000, 700, 30), /paper minimum/);
  assert.match(MoonPricing.capNotice(25000, 500, 30), /\$40\.00/);
});

test('the maximum whole-cent stake fits the gross limit without rounding up', () => {
  const { maxStake, overCap, capNotice } = MoonPricing;
  assert.equal(maxStake(10), 2000);
  assert.equal(maxStake(3), 6666.66);
  assert.equal(maxStake(2e6), .01);
  assert.equal(maxStake(2e6 + 1), 0);
  for (const d of [null, 0, 1, -1, NaN, Infinity]) assert.equal(maxStake(d), null);
  for (const d of [2.65, 20000 / 12.13, 3.413, 23.89, 1.25, 155589, 2e6 + 1]) {
    const stake = maxStake(d);
    close(stake * 100, Math.round(stake * 100));
    assert.ok(!overCap(stake * d));
    assert.ok(overCap((stake + .01) * d));
  }
  assert.equal(capNotice(20000, 3), '');
  assert.match(capNotice(20000.001, 3), /Over \$20,000.*\$6,666\.66/);
  assert.match(capNotice(50000, 5e6), /even at a \$0\.01 stake/);
});

test('manual quotes retain the full price while automated singles and qualified picks respect the cap', () => {
  const even = [row('a', { A:[2,2] })];
  assert.equal(suggestions(even, null, 10000, now).best.gross, 20000);
  assert.equal(suggestions(even, null, 10000.01, now).best, null);
  const offers = { Offer:[1.34,3.8], Ref1:[1.2,5.4], Ref2:[1.22,5.2] };
  const events = [row('a', offers)];
  assert.equal(quote(events, [pick('a')], 15000).gross, 20100);
  const above = suggestions(events, null, 15000, now);
  assert.deepEqual(above, { best:null, qualified:null, tenfold:null });
  assert.equal(suggestions(events, ['Ref1'], 15000, now).best.gross, 18000);
  assert.equal(suggestions(events, null, 14925.37, now).qualified.book, 'Offer');
  assert.equal(suggestions(events, null, 14925.38, now).qualified, null);
});

test('near 10× rejects tickets that exceed the cap after repricing across books', () => {
  const events = [row('a', { A:[2,1.4], B:[2,1.4] }), row('b', { A:[5,1.1], B:[5.25,1.1] })];
  assert.equal(suggestions(events, ['A'], 2000, now).tenfold.gross, 20000);
  assert.equal(suggestions(events, ['A'], 2000.01, now).tenfold, null);
  assert.equal(suggestions(events, null, 2000, now).tenfold, null);
  assert.equal(quote(events, [pick('a'),pick('b')], 2000).gross, 21000);
});

test('over-limit hedges are excluded while two-ticket what-if calculations stay unrestricted', () => {
  const events = [row('a', { A:[2,2] })];
  assert.equal(hedge(events, [pick('a')], 10000, 20000).stake, 10000);
  assert.equal(hedge(events, [pick('a')], 10001, 19000), null);
  assert.equal(hedge(events, [pick('a')], 50, 21000), null);
  assert.equal(hedge([row('a', { A:[2, 1+Number.EPSILON] })], [pick('a')], 30, 60), null);
  assert.equal(scenarios(100, 30000, 15000, 2).bothWin, 44900);
});
