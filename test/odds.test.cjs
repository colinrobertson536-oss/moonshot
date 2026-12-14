const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/odds.js');
const { parse, catalog, live } = globalThis.MoonOdds;

function book(title, a, b, draw) {
  const outcomes = [{ name: 'Away', price: b }, { name: 'Home', price: a }];
  if (draw !== undefined) outcomes.push({ name: 'Draw', price: draw });
  return { title, key: title.toLowerCase(), markets: [{ key: 'h2h', outcomes }] };
}
function event(overrides = {}) {
  return {
    id: 'e1', sport_key: 'basketball_unit', sport_title: 'L1',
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

const mmaKey = 'mma_mixed_martial_arts';
function fight(overrides = {}) {
  return event({sport_key: mmaKey, sport_title: 'MMA', ...overrides});
}

test('MMA matches both full fighter names despite typography, preserving event spelling and order', () => {
  const source = book('One', 1.53, 2.7);
  const [away, home] = source.markets[0].outcomes;
  away.name = "  ryan  o'neal ";
  home.name = 'Yair Rodriguez';
  const row = fight({home_team:'Yair Rodríguez', away_team:'Ryan O’Neal', bookmakers:[source]});
  const [matched] = parse([row]);
  assert.deepEqual(matched.outcomes, ['Yair Rodríguez','Ryan O’Neal']);
  assert.deepEqual(matched.odds, {One:[1.53,2.7]});
  assert.deepEqual(parse([{...row,sport_key:'tennis_unit'}]), []);
  home.name = 'Rodriguez';
  assert.deepEqual(parse([row]), []);
  home.name = 'Daniel Rodriguez';
  assert.deepEqual(parse([row]), []);
});

test('ambiguous fighter names and duplicate selections are never assigned by position', () => {
  const source = book('One', 1.53, 2.7);
  const [away, home] = source.markets[0].outcomes;
  away.name = 'Joaquín Pérez';
  home.name = 'JOAQUIN PEREZ';
  const row = fight({home_team:home.name, away_team:away.name, bookmakers:[source]});
  assert.deepEqual(parse([row]), []);
  row.home_team = 'Chris N.';
  assert.deepEqual(parse([row]), []);
  home.name = 'Chris N.';
  source.markets[0].outcomes.push({name:'Chris N.',price:5});
  assert.deepEqual(parse([row]), []);
});

test('a valid two-way MMA market wins over a draw market, including within a single book', () => {
  const two = book('Two', 1.6, 2.6), three = book('Three', 1.8, 2.9, 75);
  const mixed = fight({bookmakers:[three, two]});
  const [row] = parse([mixed]);
  assert.deepEqual(row.outcomes, ['Home','Away']);
  assert.deepEqual(row.odds, {Two:[1.6,2.6]});
  const [drawOnly] = parse([fight({bookmakers:[three, book('Bad', 1.8)]})]);
  assert.deepEqual(drawOnly.outcomes, ['Home','Away','Draw']);
  assert.deepEqual(drawOnly.odds, {Three:[1.8,2.9,75]});
  const [other] = parse([{...mixed, sport_key:'basketball_unit'}]);
  assert.deepEqual(other.odds, {Three:[1.8,2.9,75]});
  three.markets.push(two.markets[0]);
  assert.deepEqual(parse([fight({bookmakers:[three]})])[0].odds,{Three:[1.6,2.6]});
});

test('MMA coverage explains price exclusions without exposing raw data or adding unpriced events', async t => {
  const now = Date.UTC(2027,0,16,12);
  t.mock.method(Date,'now',()=>now);
  const fresh = book('Only', 1.8, 2.1), stale = book('Old', 1.8, 2.1);
  fresh.last_update = new Date(now - 6 * 3600000).toISOString();
  stale.markets[0].last_update = new Date(now - 6 * 3600000 - 1).toISOString();
  const rows = [[fresh,stale], [stale], [book('Kalshi', 1.7, 2.3)], [book('Partial',1.6)], [],
    [book('Three',1.8,2.1,90)], [{key:'one',markets:[{key:'totals'}]}]].map((bookmakers,i) =>
      fight({bookmakers,id:'private-id-'+i,commence_time:(now+60000*(i+1))/1000}));
  rows.push(fight({id:'past',commence_time:now/1000}),fight({id:'complete',completed:true}),
    fight({id:'bad',home_team:null}),fight({id:'badtime',commence_time:'invalid'}));
  mockFetch(t, async url => Response.json(url.includes(mmaKey) ? rows : [event({id:'other'})]));
  const result = await live('private_key',[mmaKey,'basketball_unit']);
  assert.deepEqual(result.mmaCoverage, {failed:false,
    rows:['priced','stale','unsupported','incomplete','incomplete','priced','unsupported'].map((state,i) =>
      ({start:new Date(now+60000*(i+1)).toISOString(), outcomes:['Home','Away'],state}))});
  assert.deepEqual(result.events.map(e=>e.id),['private-id-0','private-id-5','other']);
  assert.deepEqual(result.events[0].odds,{Only:[1.8,2.1]});
  assert.equal(Object.hasOwn(result.events[0],'mmaCoverage'),false);
});

test('coverage distinguishes omitted, empty and failed MMA batches, including total failures', async t => {
  let failed = false;
  mockFetch(t, async url => {
    if (!url.includes(mmaKey)) return Response.json([event()]);
    return failed ? new Response('ignored',{status:429}) : Response.json([]);
  });
  assert.equal(Object.hasOwn(await live('x',['basketball_unit']),'mmaCoverage'),false);
  assert.deepEqual((await live('x',[mmaKey])).mmaCoverage,{rows:[],failed:false});
  failed = true;
  assert.deepEqual((await live('x',[mmaKey,'basketball_unit'])).mmaCoverage,{rows:[],failed:true});
  await assert.rejects(live('x',[mmaKey]),err=>{
    assert.deepEqual(err.mmaCoverage,{rows:[],failed:true});
    return /rate limit/.test(err.message);
  });
});

test('only supplied complete prices are returned and parsed rows are independent', () => {
  assert.equal(Object.hasOwn(MoonOdds, 'demo'), false);
  assert.deepEqual(parse([]), []);
  const raw = [event(), event({ id: 'e2', sport_key: 'sport_unit' })];
  const rows = parse(raw, { upcomingOnly: true });
  assert.deepEqual(rows.map(row => row.id), ['e1', 'e2']);
  rows[0].odds.Test[0] = 0;
  assert.equal(parse(raw)[0].odds.Test[0], 1.5);
  assert.equal(rows[1].odds.Test[0], 1.5);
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
    sport_key: 'soccer_unit', sport_title: 'L2',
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
  const group = [wrong, stale, lay, { ...book('Exchange', 1.91, 1.95), key: 'betfair_ex_unit' },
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
      { key: 'soccer_unit', title: 'L2', group: 'Soccer', active: true, has_outrights: false },
      { key: 'soccer_other', active: false },
      { key: 'golf_winner', active: true, has_outrights: true }
    ]);
  });
  assert.deepEqual(await catalog(' test_key '), [{ key: 'soccer_unit', sport: 'Soccer', league: 'L2' }]);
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
  const res = await live('test_key', ['basketball_unit']);
  assert.equal(res.events.length, 1);
  assert.equal(res.remaining, 0);
  assert.deepEqual(calls[0], {
    url: 'https://api.the-odds-api.com/v4/sports/basketball_unit/odds/?markets=h2h&regions=us&oddsFormat=decimal',
    options: { headers: { 'x-api-key': 'test_key' } }
  });
  await assert.rejects(catalog('test_key'), error => !error.message.includes('test_key') && /credits/.test(error.message));
});
