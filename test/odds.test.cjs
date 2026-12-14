const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/odds.js');
const { demo, parse, catalog, live } = globalThis.MoonOdds;

function book(title, a, b, draw) {
  const outcomes = [{ name: 'Away', price: b }, { name: 'Home', price: a }];
  if (draw !== undefined) outcomes.push({ name: 'Draw', price: draw });
  return { title, key: title.toLowerCase(), markets: [{ key: 'h2h', outcomes }] };
}
function event(overrides = {}) {
  return {
    id: 'e1', sport_key: 'basketball_nba', sport_title: 'NBA',
    commence_time: new Date(Date.now() + 3600000).toISOString(),
    home_team: 'Home', away_team: 'Away', bookmakers: [book('Test', 1.5, 2.8)],
    ...overrides
  };
}
function mockFetch(t, fn) {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = fn;
}

test('practice events are fresh, independent copies with a possible $14k target', () => {
  const slate = demo();
  for(const league of ['NCAAB','UFC','NFL','NCAAF'])assert.ok(slate.some(e=>e.league===league));
  assert.equal(new Set(slate.map(e => e.id)).size, slate.length);
  for (const row of slate) {
    assert.ok(Date.parse(row.start) > Date.now());
    assert.equal(Object.keys(row.odds).length, 3);
    for (const odds of Object.values(row.odds)) {
      assert.equal(odds.length, row.outcomes.length);
      assert.ok(odds.every(price => price > 1));
      assert.ok(odds.reduce((sum, x) => sum + 1 / x, 0) > 1);
    }
  }
  const largest = slate.map(e => Math.max(...e.odds.Summit)).sort((a, b) => b - a);
  assert.ok(largest.slice(0, 6).reduce((n, x) => n * x, 30) > 14000);
  slate[0].odds.Summit[0] = 0;
  assert.ok(demo()[0].odds.Summit[0] > 1);
});

test('orders each price by participant and preserves historical games', () => {
  const h = event({
    commence_time: '2020-01-01T12:00:00Z',
    bookmakers: [book('One', -200, 180), book('Two', 1.51, 2.7)]
  });
  const data = { timestamp: '2019-12-30T12:00:00Z', data: [h, h] };
  const matches = parse(JSON.stringify(data));
  assert.equal(matches.length, 1);
  assert.deepEqual(matches[0].outcomes, ['Home', 'Away']);
  assert.deepEqual(matches[0].odds, { One: [1.5, 2.8], Two: [1.51, 2.7] });
  assert.equal(matches[0].sport, 'Basketball');
  assert.deepEqual(parse(data, { upcomingOnly: true }), []);
});

test('handles a three-way American market and excludes a two-way soccer market', () => {
  const game = event({
    sport_key: 'soccer_epl', sport_title: 'EPL',
    bookmakers: [book('Full', 120, 250, 210), book('Partial', 1.5, 2.7)]
  });
  const [row] = parse([game]);
  assert.deepEqual(row.outcomes, ['Home', 'Away', 'Draw']);
  assert.deepEqual(row.odds, { Full: [2.2, 3.5, 3.1] });
  game.bookmakers.shift();
  assert.equal(parse([game]).length, 0);
});

test('rejects malformed, lay, missing, non-numeric, stale and exchange lines', () => {
  const wrong = book('Wrong', 1.65, 2.3);
  wrong.markets[0].outcomes[0].name = 'Wrong';
  const stale = book('Stale', 1.7, 2.2);
  stale.last_update = '2020-01-01T00:00:00Z';
  const lay = book('Other', 1.6, 2.5);
  lay.markets[0].key = 'h2h_lay';
  const group = [wrong, stale, lay, book('matchbook', 1.91, 1.95),
    book('Miss', 1.36), book('Null', 1.36, null), book('Text', 3, '1.4'),
    book('Invalid', 0, 2), book('__proto__', 2, 4), null, {}];
  assert.deepEqual(parse([event({ bookmakers: group })], { upcomingOnly: true }), []);
  assert.throws(() => parse('}'), /valid JSON/);
  assert.throws(() => parse({ wrong: [] }), /array/);
  assert.deepEqual(parse([event({ commence_time: 'invalid' }), null, {}]), []);
});

test('keeps bookmakers that share titles distinct across a slate', () => {
  const a = event();
  const b = event({ id: 'e2', bookmakers: [{ ...book('Test', 1.6, 2.5), key: 'test_uk' }] });
  const rows = parse([a, b]);
  assert.deepEqual(Object.keys(rows[0].odds), ['Test']);
  assert.deepEqual(Object.keys(rows[1].odds), ['Test (test_uk)']);
});

test('catalog uses private headers and omits outright or inactive markets', async t => {
  let request;
  mockFetch(t, async (url, options) => {
    request = { url, options };
    return Response.json([
      { key: 'soccer_epl', title: 'EPL', group: 'Soccer', active: true, has_outrights: false },
      { key: 'soccer_other', active: false },
      { key: 'golf_winner', active: true, has_outrights: true }
    ]);
  });
  assert.deepEqual(await catalog(' test_key '), [{ key: 'soccer_epl', sport: 'Soccer', league: 'EPL' }]);
  assert.equal(request.url, 'https://api.the-odds-api.com/v4/sports/');
  assert.equal(request.options.headers['x-api-key'], 'test_key');
  assert.equal(request.options.redirect, 'error');
});

test('league batching deduplicates, limits concurrency, removes started games and isolates failures', async t => {
  let active = 0, peak = 0;
  const urls = [];
  mockFetch(t, async url => {
    const index = urls.push(new URL(url));
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 3));
    active--;
    if (index === 2) return new Response('untrusted error', { status: 429 });
    return Response.json([event({ id: 'e' + index }), event({ id: 'old', commence_time: 1600000000 })],
      { headers: { 'x-requests-remaining': String(20 - index) } });
  });
  const result = await live('test_key', ['a', 'a', 'b', 'c', 'd'], ['us', 'us2']);
  assert.equal(peak, 3);
  assert.equal(urls.length, 4);
  assert.equal(urls[0].searchParams.get('regions'), 'us,us2');
  assert.equal(urls[0].searchParams.get('oddsFormat'), 'decimal');
  assert.equal(urls[0].searchParams.get('markets'), 'h2h');
  assert.equal(result.remaining, 16);
  assert.equal(result.events.length, 3);
  assert.match(result.warnings[0], /rate limit/);
});

test('validates inputs before fetching and redacts network errors', async t => {
  let calls = 0;
  mockFetch(t, async () => { calls++; throw new Error('test_key'); });
  await assert.rejects(catalog(''), /key/);
  await assert.rejects(live('test_key', ['../wrong']), /leagues/);
  await assert.rejects(live('test_key', ['okay'], []), /region/);
  await assert.rejects(live('test_key', Array.from({ length: 21 }, (_, i) => 'l' + i)), /20/);
  assert.equal(calls, 0);
  await assert.rejects(live('test_key', ['okay']), error => !error.message.includes('test_key'));
  assert.equal(calls, 1);
});

test('desktop bridge returns parsed JSON, preserves zero credits and never exposes upstream messages', async t => {
  t.after(() => { delete globalThis.moonFetch; });
  const calls = [];
  globalThis.moonFetch = async (url, options) => {
    calls.push({ url, options });
    if (calls.length > 1) return { ok: false, status: 401, data: { message: 'test_key' } };
    return { ok: true, status: 200, remaining: 0, data: [event()] };
  };
  const res = await live('test_key', ['basketball_nba']);
  assert.equal(res.events.length, 1);
  assert.equal(res.remaining, 0);
  assert.deepEqual(calls[0], {
    url: 'https://api.the-odds-api.com/v4/sports/basketball_nba/odds/?markets=h2h&regions=us&oddsFormat=decimal',
    options: { headers: { 'x-api-key': 'test_key' } }
  });
  await assert.rejects(catalog('test_key'), error => !error.message.includes('test_key') && /credits/.test(error.message));
});
