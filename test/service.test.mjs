// Run with node --test test/service.test.mjs.
// Only in-memory Requests reach the built Worker. No account or network is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import worker from '../server/worker.mjs';

const minute = 60000;
const apiKey = 'synthetic-provider-key-for-tests';
const serverKey = 'local-room-key-this-is-not-a-production-credential';
const leagues = ['basketball_nba', 'americanfootball_nfl', 'baseball_mlb', 'icehockey_nhl',
  'mma_mixed_martial_arts', 'basketball_ncaab', 'americanfootball_ncaaf', 'tennis_test'];
const request = {action: 'create', apiKey, leagues: leagues.slice(0, 2), regions: ['us']};
const wrongCode = 'MS2-' + '0'.repeat(32);
const wrongAdmin = 'ADM-' + '0'.repeat(32);

// Return isolated snapshots. Check conditions at write time and never recreate
// a removed object on a stale ETag match.
class Bucket {
  async list({prefix,limit}) {
    const keys = Array.from(this.entries.keys()).sort().filter(key=>key.startsWith(prefix));
    return {objects:keys.slice(0,limit).map(key=>({key}))};
  }
  entries = new Map();
  conflicts = 0;
  async get(key) {
    const value = this.entries.get(key);
    if (!value) return null;
    const {etag, body} = value;
    await this.beforeReturn?.(key);
    return {etag, json: async () => JSON.parse(body)};
  }
  async put(key, body, {onlyIf} = {}) {
    if (this.blockCreate && onlyIf?.etagDoesNotMatch === '*') return null;
    const current = this.entries.get(key);
    const ok = onlyIf?.etagDoesNotMatch === '*' ? !current :
      typeof onlyIf?.etagMatches === 'string' && onlyIf.etagMatches === current?.etag;
    if (!ok) {
      this.conflicts++;
      return null;
    }
    const etag = createHash('sha256').update(body).digest('hex');
    this.entries.set(key, {etag, body});
    return {etag};
  }
  async delete(key) {
    for (const id of [key].flat()) this.entries.delete(id);
  }
  dump() { return JSON.stringify([...this.entries]); }
}

test('later requests sweep old rooms even when nobody reuses a code', async t=>{
  const {post,clock,bucket,env}=fixture(t);
  const old=await post(request);
  clock.now=old.expires+86400000;
  await post(request);
  assert.equal(bucket.entries.size,2);
  const tasks=[];
  await worker.fetch(new Request('https://local.invalid/room',{method:'POST',body:'{"action":"demo"}'}),env,{waitUntil:p=>tasks.push(p)});
  await Promise.all(tasks);
  assert.equal(bucket.entries.size,1);
});
function fixture(t) {
  const bucket = new Bucket();
  const env = {ROOM_SECRET: serverKey, BUCKET: bucket};
  const clock = {now: Date.parse('2026-12-13T15:00:00.000Z')};
  const provider = {catalogs: 0, prices: [], status: 200};
  t.mock.method(Date, 'now', () => clock.now);
  t.mock.method(globalThis, 'fetch', async (raw, options) => {
    const url = new URL(raw);
    assert.equal(url.origin, 'https://api.the-odds-api.com');
    assert.ok(!raw.includes(apiKey));
    assert.equal(options.headers['x-api-key'], apiKey);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    if (url.pathname === '/v4/sports/') {
      provider.catalogs++;
      if (provider.invalid) return Response.json({message: apiKey}, {status: 401});
      return Response.json(leagues.map(key => ({key, active: true, title: key, has_outrights: false})));
    }
    const [, key] = url.pathname.match(/^\/v4\/sports\/([a-z_]+)\/odds\/?$/);
    assert.ok(leagues.includes(key));
    assert.equal(url.searchParams.get('markets'), 'h2h');
    assert.equal(url.searchParams.get('oddsFormat'), 'decimal');
    provider.prices.push({key, regions: url.searchParams.get('regions')});
    await provider.beforeReply?.(key);
    if (provider.status !== 200 || provider.failLeague === key) {
      return Response.json({message: apiKey}, {status: provider.status !== 200 ? provider.status : 429});
    }
    if (provider.empty) return Response.json([]);
    return Response.json([{
      id: 'private-provider-id-' + key, sport_key: key, sport_title: key,
      home_team: 'North', away_team: 'South', ignored: apiKey,
      commence_time: new Date(clock.now + 60 * minute).toISOString(),
      bookmakers: [{
        key: 'private-book-key', title: 'Test Book', markets: [{
          key: 'h2h', outcomes: [{name: 'North', price: 1.88}, {name: 'South', price: 1.98}]
        }]
      }]
    }], {headers: {'x-requests-remaining': '9876543'}});
  });
  async function post(payload, expected = 200) {
    const input = new Request('https://local.invalid/room', {
      method: 'POST', headers: {'Content-Type': 'text/plain;charset=UTF-8'},
      body: typeof payload === 'string' ? payload : JSON.stringify(payload)
    });
    const response = await worker.fetch(input, env);
    const raw = await response.text();
    for (const secret of [apiKey, serverKey, 'private-provider-id-', 'private-book-key', '9876543']) {
      assert.ok(!raw.includes(secret), 'Private data must not appear in the room response');
    }
    assert.equal(response.status, expected, raw.slice(0, 150));
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    const data = JSON.parse(raw);
    if (expected >= 400) assert.deepEqual(Object.keys(data), ['error']);
    if (payload?.action === 'read') {
      for (const field of ['code', 'admin', 'owner', 'box', 'apiKey', 'leagues', 'regions']) {
        assert.ok(!Object.hasOwn(data, field));
      }
    }
    return data;
  }
  const read = (code, status) => post({action: 'read', code}, status);
  const revoke = (code, admin, status) => post({action: 'revoke', code, admin}, status);
  return {env, bucket, provider, clock, post, read, revoke};
}

test('a verified host gets distinct credentials, never a raw storage key or provider response', async t => {
  const {bucket, provider, clock, post, read} = fixture(t);
  const host = await post(request);
  assert.match(host.code, /^MS2-[a-f0-9]{32}$/);
  assert.match(host.admin, /^ADM-[a-f0-9]{32}$/);
  assert.equal(host.remaining, 100);
  assert.equal(host.expires - clock.now, 7 * 24 * 60 * minute);
  assert.equal(provider.catalogs, 1);
  assert.equal(provider.prices.length, 0);
  assert.equal(bucket.entries.size, 1);
  const board = await read(host.code);
  assert.equal(board.kind, 'Live');
  assert.equal(board.updatedAt, clock.now);
  assert.equal(board.cost, 2);
  assert.equal(board.remaining, 98);
  assert.deepEqual(board.events.map(e => e.id), ['e1', 'e2']);
  assert.deepEqual(board.events[0].odds, {'Test Book': [1.88, 1.98]});
  assert.deepEqual(provider.prices, request.leagues.map(key => ({key, regions: 'us'})));
  for (const value of [host.admin, host.code, apiKey, serverKey, 'private-provider-id-']) {
    assert.ok(!bucket.dump().includes(value));
    assert.ok(!JSON.stringify(board).includes(value));
  }
});

test('bad credentials, inactive leagues, duplicate selections and creation conflicts cannot open rooms', async t => {
  const {provider, bucket, post} = fixture(t);
  for (const payload of [
    {...request, apiKey: 'short'}, {...request, leagues: []},
    {...request, leagues: [leagues[0], leagues[0]]}, {...request, regions: ['unsupported']},
    {...request, regions: ['us', 'uk', 'eu']}, {...request, leagues: [...leagues, 'one_more']}
  ]) await post(payload, 400);
  assert.equal(provider.catalogs, 0);
  await post({...request, leagues: ['inactive']}, 400);
  provider.invalid = true;
  await post(request, 403);
  provider.invalid = false;
  bucket.blockCreate = true;
  await post(request, 409);
  assert.equal(bucket.entries.size, 0);
  assert.equal(provider.prices.length, 0);
});

test('guest, malformed, and unrelated host tokens cannot revoke a room', async t => {
  const {post, read, revoke, provider, bucket} = fixture(t);
  const a = await post(request), b = await post(request);
  assert.notEqual(a.code, b.code);
  assert.notEqual(a.admin, b.admin);
  const denied = await read(wrongCode, 403);
  for (const token of [a.admin, a.code.slice(0, -1), null, '']) {
    assert.deepEqual(await read(token, 403), denied);
  }
  for (const token of [a.code, b.admin, wrongAdmin, null]) {
    assert.deepEqual(await revoke(a.code, token, 403), denied);
  }
  assert.deepEqual(await revoke(a.code, a.admin), {closed: true});
  assert.deepEqual(await read(a.code, 403), denied);
  assert.deepEqual(await revoke(a.code, a.admin, 403), denied);
  assert.equal(bucket.entries.size, 1);
  assert.equal(provider.prices.length, 0);
  assert.equal((await read(b.code)).kind, 'Live');
});

test('five-minute cache and allowance apply to every guest, including at the exact boundary', async t => {
  const {post, read, provider, clock} = fixture(t);
  const {code} = await post({...request, leagues, regions: ['us', 'us2']});
  for (let round = 1; round <= 6; round++) {
    const board = await read(code);
    assert.equal(board.cost, 16);
    assert.equal(board.remaining, 100 - round * 16);
    assert.equal(board.next, clock.now + 5 * minute);
    clock.now = board.next - 1;
    assert.deepEqual(await read(code), board);
    assert.equal(provider.prices.length, round * leagues.length);
    clock.now++;
  }
  await read(code, 429);
  assert.equal(provider.prices.length, 48);
  assert.ok(provider.prices.every(p => p.regions === 'us,us2'));
});

test('provider outages reserve allowance and enforce cooldown even without a usable board', async t => {
  const {post, read, provider, clock} = fixture(t);
  const {code} = await post(request);
  provider.status = 401;
  await read(code, 503);
  await read(code, 429);
  assert.equal(provider.prices.length, 2);
  clock.now += 5 * minute;
  provider.status = 200;
  provider.empty = true;
  await read(code, 503);
  clock.now += 5 * minute;
  provider.empty = false;
  provider.failLeague = request.leagues[1];
  const board = await read(code);
  assert.equal(board.remaining, 94);
  assert.equal(board.events.length, 1);
  assert.equal(board.warnings.length, 1);
});

test('concurrent readers of one ETag can reserve only one provider batch', {timeout: 5000}, async t => {
  const {post, read, provider, bucket} = fixture(t);
  const {code} = await post(request);
  const both = Promise.withResolvers();
  let count = 0;
  bucket.beforeReturn = async () => {
    if (++count === 2) both.resolve();
    await both.promise;
  };
  const results = await Promise.all([200, 409].map(async () => {
    const res = await worker.fetch(new Request('https://local.invalid/room', {
      method: 'POST', body: JSON.stringify({action: 'read', code})
    }), {ROOM_SECRET: serverKey, BUCKET: bucket});
    await res.text();
    return res.status;
  }));
  assert.deepEqual(results.sort(), [200, 409]);
  assert.equal(bucket.conflicts, 1);
  assert.equal((await read(code)).remaining, 98);
  assert.equal(provider.prices.length, 2);
});

test('revoking a busy room prevents stale writes and disallows parallel billable reads', {timeout: 5000}, async t => {
  const {post, read, revoke, provider, bucket} = fixture(t);
  const {code, admin} = await post(request);
  const started = Promise.withResolvers(), allow = Promise.withResolvers();
  provider.beforeReply = async () => { started.resolve(); await allow.promise; };
  const pending = read(code, 403);
  try {
    await started.promise;
    await read(code, 409);
    await revoke(code, admin);
  } finally { allow.resolve(); }
  await pending;
  assert.equal(bucket.entries.size, 0);
  assert.equal(provider.prices.length, 2);
  await read(code, 403);
});

test('a live invite expires before cached data can be returned and before another provider call', async t => {
  const {post, read, bucket, clock, provider} = fixture(t);
  const {code, expires} = await post(request);
  clock.now = expires - 1;
  await read(code);
  clock.now = expires;
  await read(code, 403);
  assert.equal(bucket.entries.size, 0);
  assert.equal(provider.prices.length, 2);
});

test('a result arriving after expiry is never delivered', async t => {
  const {post, read, clock, provider} = fixture(t);
  const {code, expires} = await post(request);
  clock.now = expires - 1;
  provider.beforeReply = () => { clock.now = expires; };
  await read(code, 403);
  await read(code, 403);
  assert.equal(provider.prices.length, 2);
});

test('stateless demo rooms expire after thirty minutes without accessing live odds', async t => {
  const {post, read, clock, provider, bucket} = fixture(t);
  const {code, expires} = await post({action: 'demo'});
  assert.equal(expires, clock.now + 30 * minute);
  const board = await read(code);
  assert.equal(board.kind, 'Demo');
  assert.equal(board.remaining, null);
  assert.ok(board.events.length);
  clock.now = expires;
  await read(code, 403);
  assert.equal(provider.catalogs, 0);
  assert.equal(provider.prices.length, 0);
  assert.equal(bucket.entries.size, 0);
});

test('only valid POST bodies are accepted and unconfigured services fail closed', async t => {
  const {post, env, provider} = fixture(t);
  for (const invalid of ['{', 'null', '{"action":"unknown"}', ' '.repeat(4097) + '{}']) await post(invalid, 400);
  const call = (method, path = '/room') => worker.fetch(new Request('https://local.invalid' + path, {method}), env);
  assert.equal((await call('OPTIONS')).status, 204);
  assert.equal((await call('GET')).status, 405);
  assert.equal((await call('GET', '/other')).status, 404);
  env.ROOM_SECRET = '';
  await post(request, 503);
  assert.equal(provider.catalogs, 0);
});
