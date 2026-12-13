const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/odds.js');
require('../src/engine.js');
require('../src/history.js');
const sample = require('../examples/history.json');
const { run } = globalThis.MoonHistory;
const settings = { stake: 30, target: 14000, maxLegs: 8, mode: 'chance' };

function event(id, sport = 'basketball_nba') {
  const outcomes = [{ name: 'North', price: 1.4 }, { name: 'South', price: 3 }];
  if (sport === 'soccer_epl') outcomes.push({ name: 'Draw', price: 4 });
  return {
    id, sport_key: sport, home_team: 'North', away_team: 'South', commence_time: '2025-08-01T12:00:00Z',
    bookmakers: [{ key: 'demo', markets: [{ key: 'h2h', outcomes }] }]
  };
}

test('the sample plays all three fictional slates under each default ranking', () => {
  for (const mode of ['chance', 'payout', 'value']) {
    assert.deepEqual(run(sample, { ...settings, mode, books: [] }), {
      count: 3, played: 3, wins: 0, skipped: 0, net: -90, staked: 90, approximate: false
    });
  }
});

test('settles a draw, a loss and a no-ticket slate without charging the skipped stake', () => {
  const raw = { slates: [
    { odds: { timestamp: '2025-08-01T10:00:00Z', data: [event('a', 'soccer_epl'), event('b')] },
      winners: { a: 'Draw', b: 'South' } },
    { odds: [event('c'), event('d')], winners: { c: 'North', d: 'South' } },
    { odds: [event('e')] }
  ] };
  assert.deepEqual(run(raw, { ...settings, target: 270, mode: 'payout' }), {
    count: 3, played: 2, wins: 1, skipped: 1, net: 300, staked: 60, approximate: false
  });
});

test('ranking changes the picks and recorded outcomes never steer selection', () => {
  const raw = { slates: [{ odds: [event('a'), event('b')], winners: { a: 'North', b: 'North' } }] };
  assert.equal(run(raw, { ...settings, target: 0, mode: 'chance' }).wins, 1);
  assert.equal(run(raw, { ...settings, target: 0, mode: 'payout' }).wins, 0);
  raw.slates[0].winners = { a: 'South', b: 'South' };
  assert.equal(run(raw, { ...settings, target: 0, mode: 'chance' }).wins, 0);
});

test('rejects missing or invalid results even when an earlier leg already lost', () => {
  for (const b of [undefined, 'north', 'Draw', null]) {
    const raw = { slates: [{ odds: [event('a'), event('b')], winners: { a: 'North', b } }] };
    assert.throws(() => run(raw, { ...settings, target: 0, mode: 'payout' }), /winner for event b/);
  }
});

test('rejects repeated events, non-pregame snapshots and oversized input', () => {
  assert.throws(() => run({ slates: [sample.slates[0], sample.slates[0]] }, settings), /unique/);
  const odds = { timestamp: '2025-08-01T12:00:00Z', data: [event('a')] };
  assert.throws(() => run({ slates: [{ odds }] }, settings), /timestamp/);
  assert.throws(() => run({ slates: Array(101).fill({}) }, settings), /100/);
  assert.throws(() => run({ slates: [{ odds: Array(101) }] }, settings), /100/);
  assert.throws(() => run(sample, { ...settings, mode: 'random' }), /ranking/);
});
