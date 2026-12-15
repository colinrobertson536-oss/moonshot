'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { scoreRequest } = require('../desktop/odds-bridge.cjs');

test('preload forwards just the sport and date to the score IPC handler', async () => {
  const exposed = {};
  const electron = {
    contextBridge: { exposeInMainWorld: (key, value) => { exposed[key] = value; } },
    ipcRenderer: { invoke: async (...args) => args }
  };
  const preload = readFileSync(require.resolve('../desktop/preload.cjs'), 'utf8');
  vm.runInNewContext(preload, { require(name) { assert.equal(name, 'electron'); return electron; } });
  const sent = await exposed.moonScores('americanfootball_nfl', '20260101', { apiKey: 'unused' });
  assert.deepEqual(sent, ['scores:get', 'americanfootball_nfl', '20260101']);
});

test('score bridge fetches only public dated league schedules, without odds credentials', async () => {
  const base = 'https://site.api.espn.com/apis/site/v2/sports/';
  const data = { events: [{ id: '1' }], leagues: [] };
  for (const [key, path, group = ''] of [
    ['basketball_ncaab', 'basketball/mens-college-basketball', '&groups=50'],
    ['basketball_wncaab', 'basketball/womens-college-basketball', '&groups=50'],
    ['americanfootball_ncaaf', 'football/college-football', '&groups=80'],
    ['americanfootball_nfl', 'football/nfl'],
    ['mma_mixed_martial_arts', 'mma/ufc'],
    ['basketball_nba', 'basketball/nba'],
    ['basketball_wnba', 'basketball/wnba'],
    ['icehockey_nhl', 'hockey/nhl'],
    ['baseball_mlb', 'baseball/mlb']
  ]) {
    const result = await scoreRequest(key, '20240229', async (url, options) => {
      assert.equal(url, base + path + '/scoreboard?dates=20240229' + group + '&limit=500');
      assert.equal(options.method, 'GET');
      assert.equal(options.headers, undefined);
      assert.equal(options.body, undefined);
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      return Response.json(data);
    });
    assert.deepEqual(result, data);
  }
});

test('invalid league names, paths, malformed or impossible dates never reach the score feed', async () => {
  let calls = 0;
  const send = () => { calls++; };
  for (const key of [
    '', null, ['basketball_nba'], 'constructor', '__proto__', 'toString',
    'basketball_nba/../', 'https://example.invalid', 'football/nfl', 'basketball_nba?'
  ]) await assert.rejects(scoreRequest(key, '20260101', send), /Invalid score request/);
  for (const date of [
    undefined, null, 20260101, ['20260101'], '', '00000000', '20260229',
    '20260431', '20260001', '20261331', '20260100', '20261210\n', '20260101&limit=1',
    '20260101%26', '2026-01-01', '20260101-20260301'
  ]) await assert.rejects(scoreRequest('basketball_nba', date, send), /Invalid score request/);
  assert.equal(calls, 0);
});

test('score transport rejects network errors, non-success status, invalid or oversized responses', async () => {
  for (const send of [
    async () => { throw new Error('private'); },
    async () => Response.json({ events: [] }, { status: 403 }),
    async () => new Response('invalid JSON'),
    async () => Response.json({ events: null }),
    async () => Response.json([]),
    async () => Response.json({ events: [] }, { headers: { 'content-length': '12582913' } }),
    async () => Response.json({ events: [], extra: 'x'.repeat(12 * 1024 * 1024) })
  ]) await assert.rejects(scoreRequest('baseball_mlb', '20260731', send), /^Error: Could not retrieve scores\.$/);
});
