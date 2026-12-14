const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/odds.js');
require('../src/engine.js');
require('../src/history.js');
const { run } = globalThis.MoonHistory;
const settings = { stake: 30, minChance: 0, minLegs: 2, maxLegs: 8, mode: 'chance' };

function event(id, sport = 'sport_unit') {
  const outcomes = [{ name: 'North', price: 1.4 }, { name: 'South', price: 3 }];
  if (sport === 'soccer_unit') outcomes.push({ name: 'Draw', price: 4 });
  return {
    id, sport_key: sport, home_team: 'North', away_team: 'South', commence_time: '2025-08-01T12:00:00Z',
    bookmakers: [{ key: 'a', markets: [{ key: 'h2h', outcomes }] }]
  };
}

test('all ranking modes settle each independently priced slate', () => {
  const slates = Array.from({ length: 3 }, (_, i) => ({
    odds: [event('a' + i), event('b' + i)], winners: { ['a' + i]: 'South', ['b' + i]: 'North' }
  }));
  for (const mode of ['chance', 'payout', 'value', 'near']) {
    assert.deepEqual(run({ slates }, { ...settings, minChance: 0.40, mode, books: [] }), {
      count: 3, played: 3, wins: 0, skipped: 0, net: -90, staked: 90, approximate: false
    });
  }
});

test('settles a draw, a loss and a no-ticket slate without charging the skipped stake', () => {
  const raw = { slates: [
    { odds: { timestamp: '2025-08-01T10:00:00Z', data: [event('a', 'soccer_unit'), event('b')] },
      winners: { a: 'Draw', b: 'South' } },
    { odds: [event('c'), event('d')], winners: { c: 'North', d: 'South' } },
    { odds: [event('e')] }
  ] };
  assert.deepEqual(run(raw, { ...settings, mode: 'payout' }), {
    count: 3, played: 2, wins: 1, skipped: 1, net: 300, staked: 60, approximate: false
  });
});

test('ranking changes the picks and recorded outcomes never steer selection', () => {
  const raw = { slates: [{ odds: [event('a'), event('b')], winners: { a: 'North', b: 'North' } }] };
  assert.equal(run(raw, { ...settings, mode: 'chance' }).wins, 1);
  assert.equal(run(raw, { ...settings, mode: 'payout' }).wins, 0);
  raw.slates[0].winners = { a: 'South', b: 'South' };
  assert.equal(run(raw, { ...settings, mode: 'chance' }).wins, 0);
});

test('payout replay honors both the probability filter and the leg range', () => {
  const raw = { slates: [{ odds: [event('a'), event('b')], winners: { a: 'North', b: 'North' } }] };
  const options = { ...settings, minChance: 0.5, mode: 'payout' };
  assert.deepEqual(run(raw, options), {
    count: 1, played: 0, wins: 0, skipped: 1, net: 0, staked: 0, approximate: false
  });
  assert.deepEqual(run(raw, { ...options, minLegs: 1, maxLegs: 1 }), {
    count: 1, played: 1, wins: 1, skipped: 0, net: 12, staked: 30, approximate: false
  });
  assert.equal(run(raw, { ...options, minChance: 0.4 }).wins, 1);
  assert.equal(run(raw, { ...options, minChance: 0 }).wins, 0);
});

test('payout replay discloses a bounded search', () => {
  const odds = Array.from({ length: 20 }, (_, i) => event('g' + i));
  const winners = Object.fromEntries(odds.map(e => [e.id, 'North']));
  const r = run({ slates: [{ odds, winners }] }, { ...settings, mode: 'payout' });
  assert.equal(r.approximate, true);
  assert.equal(r.played, 1);
});

test('rejects missing or invalid results even when an earlier leg already lost', () => {
  for (const b of [undefined, 'north', 'Draw', null]) {
    const raw = { slates: [{ odds: [event('a'), event('b')], winners: { a: 'North', b } }] };
    assert.throws(() => run(raw, { ...settings, mode: 'payout' }), /winner for event b/);
  }
});

test('rejects repeated events, non-pregame snapshots and oversized input', () => {
  const slate = { odds: [event('a')] };
  assert.throws(() => run({ slates: [slate, slate] }, settings), /unique/);
  const odds = { timestamp: '2025-08-01T12:00:00Z', data: [event('a')] };
  assert.throws(() => run({ slates: [{ odds }] }, settings), /timestamp/);
  assert.throws(() => run({ slates: Array(101).fill({}) }, settings), /100/);
  assert.throws(() => run({ slates: [{ odds: Array(101) }] }, settings), /100/);
  assert.throws(() => run({ slates: [slate] }, { ...settings, mode: 'random' }), /ranking/);
});
