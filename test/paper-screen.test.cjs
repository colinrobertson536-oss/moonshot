'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/pricing.js');
require('../src/stake.js');
require('../src/schedule.js');
require('../src/paper-screen.js');
const {list} = MoonPaperScreen;
const now = new Date(2026, 11, 14, 22).getTime();
const options = {stake:30, now};
const offers = {Offer:[1.34, 3.8], Ref1:[1.2, 5.4], Ref2:[1.22, 5.2]};
const uniform = (a, b) => ({A:[a, b], B:[a, b], C:[a, b]});
const row = (id, odds = offers, delay = 3600000) => ({
  id, odds, outcomes:['Alpha', 'Beta'], league:'NFL', sport:'American Football',
  start:new Date(now + delay).toISOString()
});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10);

test('best allowed price uses every complete book for the estimate and preserves a trackable single', () => {
  const event = row('a', {...offers, Partial:[3.5], Invalid:[1.91, NaN]});
  const [t] = list([event], options);
  const expected = MoonPricing.suggestions([event], null, 30, now).qualified;
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(t[key], value);
  assert.deepEqual(t.legs, [{id:'a', index:0}]);
  assert.equal(t.event, event);
  assert.equal(t.stake, 30);
  assert.equal(t.index, 0);
  assert.equal(t.minSources, 3);
  assert.equal(t.book, 'Offer');
  close(t.decimal, 1.34);
  close(t.implied, 1/1.34);
  close(t.loss, 1-t.probability);
  const [restricted] = list([event], {...options, books:['Ref1', 'Ref2']});
  assert.equal(restricted.book, 'Ref2');
  assert.equal(restricted.probability, t.probability);
  close(restricted.gross, 36.6);
  assert.equal(restricted.qualifies, false);
  assert.deepEqual(list([event], {...options, books:['Partial']}), []);
});

test('a skeptical reference blocks positive filtering even with a positive average expected net', () => {
  const event = row('a', {...offers, Ref3:[1.33, 3.8]});
  const [t] = list([event], options);
  assert.ok(t.ev > 0 && t.low < .75 && t.probability >= .75);
  assert.equal(t.qualifies, false);
  assert.deepEqual(list([event], {...options, positive:true}), []);
  assert.equal(list([row('b')], {...options, positive:true}).length, 1);
  assert.deepEqual(list([row('few', {...offers, Ref2:[1.1]})], options), []);
});

test('75% favorites can still lose one in four in the model and have negative expected net', () => {
  const event = row('a', uniform(3.6, 1.2));
  const [t] = list([event], options);
  assert.equal(t.index, 1);
  close(t.loss, .25);
  close(t.ev, -3);
  assert.equal(t.qualifies, false);
  assert.deepEqual(list([event], {...options, positive:true}), []);
  assert.deepEqual(list([event], {...options, floor:.751}), []);
  assert.deepEqual(list([row('below', uniform(1.2, 3.5))], {...options, floor:.5}), []);
});

test('rank by estimate then expected net and exclude gross returns above the cap', () => {
  const a = row('a', uniform(1.125, 4.5));
  const b = row('b', uniform(1.25, 5));
  const c = row('c', uniform(1.05, 9.45));
  assert.deepEqual(list([a,b,c], options).map(t=>t.event.id), ['c','b','a']);
  assert.equal(list([b], {...options, stake:16000})[0].gross, 20000);
  assert.deepEqual(list([b], {...options, stake:16000.01}), []);
});

test('local calendar day differs from next 24 hours and event grouping follows the board', () => {
  const hour = 3600000;
  const events = [
    row('past', offers, -1), row('now', offers, 0), row('early'),
    {...row('tomorrow', offers, 24*hour), sport:'Basketball', league:'WNCAAB'},
    row('later', offers, 24*hour+1)
  ];
  const ids = opts => list(events, {...options, ...opts}).map(t=>t.event.id);
  assert.deepEqual(ids({}), ['early','tomorrow','later']);
  assert.deepEqual(ids({period:'today'}), ['early']);
  assert.deepEqual(ids({period:'24h'}), ['early','tomorrow']);
  assert.deepEqual(ids({group:'ncaab'}), ['tomorrow']);
});

test('omit unsupported markets, ambiguous IDs, invalid times and malformed input', () => {
  const event = row('x');
  for (const change of [{market:'totals'}, {marketKey:'spreads'}, {market:{key:'outrights'}},
    {id:' '}, {id:null}, {completed:true}, {start:'invalid'}, {start:'2027-02-30T12:30:00Z'},
    {outcomes:['Same','Same']}, {odds:null}]) {
    assert.deepEqual(list([{...event, ...change}], options), []);
  }
  assert.deepEqual(list([event, row('x',offers,-1), null], options), []);
  for (const bad of [{stake:NaN}, {stake:0}, {stake:-1}, {stake:29.99}, {now:Infinity}, {floor:NaN}, {floor:75},
    {books:[]}, {books:'A'}, {period:'week'}, {positive:'yes'}]) {
    assert.deepEqual(list([event], {...options,...bad}), []);
  }
  assert.deepEqual(list(null, options), []);
  assert.deepEqual(list([event]), []);
});
