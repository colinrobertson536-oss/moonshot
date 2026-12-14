'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { endpoint, request, roomRequest } = require('../desktop/odds-bridge.cjs');
const { readZip, writeZip, pack, unpack } = require('../desktop/zip.cjs');
const { makeIcons } = require('../desktop/icons.cjs');

const base = 'https://api.the-odds-api.com/v4/sports/';
const url = base + 'americanfootball_nfl/odds/?markets=h2h&regions=us%2Cus2&oddsFormat=decimal';

test('desktop bridge permits catalog and specific moneylines only', () => {
  assert.equal(endpoint(base), base);
  assert.equal(endpoint(url), url);
  for (const bad of [
    null, '', base + '?apiKey=wrong', base.replace('https:', 'http:'),
    url.replace('.com/', '.com.invalid/'), url + '#test', url + '&apiKey=test',
    url + '&regions=us', url.replace('h2h', 'totals'), url.replace('us2', 'xx'),
    url.replace('americanfootball_nfl', '../v4'), url.replace('americanfootball_nfl', 'x%2Ftest')
  ]) assert.equal(endpoint(bad), null);
});

test('desktop requests are scoped, transient and never follow redirects', async () => {
  const result = await request(url, 'dummy', async (target, options) => {
    assert.equal(target, url);
    assert.deepEqual(options.headers, { 'x-api-key': 'dummy' });
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json([{ id: 12 }], { headers: { 'x-requests-remaining': '0' } });
  });
  assert.deepEqual(result, { ok: true, status: 200, remaining: 0, data: [{ id: 12 }] });
  const failure = await request(base, 'dummy', async () => Response.json({ error: 'dummy' }, { status: 401 }));
  assert.deepEqual(failure, { ok: false, status: 401, remaining: null, data: null });
});

test('desktop bridge rejects malformed requests, oversized or sensitive results', async () => {
  await assert.rejects(request(base, 'a\nb', null), /Invalid odds request/);
  await assert.rejects(request(url, 'dummy', async () => { throw new Error('dummy'); }), /^Error: Could not retrieve odds\.$/);
  await assert.rejects(request(url, 'dummy', async () => Response.json({ error: 'dummy' })), /Could not retrieve/);
  await assert.rejects(request(url, 'dummy', async () =>
    Response.json([], { headers: { 'content-length': '13000000' } })), /Could not retrieve/);
});

const code = 'MS2-' + 'a1'.repeat(16);
const admin = 'ADM-' + '2b'.repeat(16);
const creation = {action: 'create', apiKey: 'dummy', leagues: ['basketball_nba'], regions: ['us', 'us2']};

test('only the fixed room service receives validated actions, including error responses', async () => {
  for (const payload of [creation, {action: 'demo'}, {action: 'read', code}, {action: 'revoke', code, admin}]) {
    const result = await roomRequest(payload, async (url, options) => {
      assert.equal(url, 'https://moonshot-rooms-536.elephantfoot123.chatgpt.site/room');
      assert.deepEqual(options.headers, { 'Content-Type': 'text/plain;charset=UTF-8' });
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.ok(options.signal instanceof AbortSignal);
      assert.deepEqual(JSON.parse(options.body), payload);
      assert.ok(Buffer.byteLength(options.body) <= 4096);
      return payload.action === 'read'
        ? Response.json({error: 'Expired'}, {status: 410})
        : Response.json({ok: true});
    });
    assert.deepEqual(result, payload.action === 'read' ? {error: 'Expired'} : {ok: true});
  }
});

test('room requests reject arbitrary fields and malformed or excessive data before sending', async () => {
  let attempts = 0;
  for (const payload of [
    null, [], {}, { action: 'read', code: 'MS2-x' }, { action: 'read', code, admin },
    { action: 'delete', code }, { action: 'demo', apiKey: 'dummy' },
    { action: 'revoke', code, admin: code }, { action: 'revoke', code, admin, extra: 'x' },
    { ...creation, url: 'https://example.invalid' }, { ...creation, apiKey: 'a\nb' },
    { ...creation, regions: ['not_allowed'] }, { ...creation, leagues: ['../'] },
    { ...creation, leagues: [] }, { ...creation, leagues: Array(10) },
    { ...creation, leagues: Array(100).fill('a'.repeat(100)) }
  ]) await assert.rejects(roomRequest(payload, () => { attempts++; }), /^Error: Invalid room request\.$/);
  assert.equal(attempts, 0);
});

test('room transport bounds declared and streamed bytes and never forwards exception details', async () => {
  const secret = {action: 'revoke', code, admin};
  for (const send of [
    async () => { throw new Error(JSON.stringify(secret)); },
    async () => Response.json({ok: true}, {headers: {'content-length': '5242881'}}),
    async () => Response.json({huge: 'x'.repeat(5 * 1024 * 1024)}),
    async () => new Response('a sensitive error ' + admin),
    async () => Response.json([admin])
  ]) await assert.rejects(roomRequest(secret, send), /^Error: Could not reach the room service\.$/);
});

test('packaging preserves compressed files, executable bits and Mac framework symlinks', () => {
  const source = new Map([
    ['App/', pack('', 0o40755)],
    ['App/Moonshot', pack('example executable', 0o100755)],
    ['App/Current', pack('Moonshot', 0o120755)],
    ['App/Füle', pack('metadata')]
  ]);
  const copy = readZip(writeZip(source));
  assert.equal(copy.size, 4);
  for (const [name, file] of source) {
    assert.equal(copy.get(name).mode, file.mode);
    assert.deepEqual(unpack(copy.get(name)), unpack(file));
  }
});

test('app icon exports have valid Mac and Windows headers', () => {
  const input = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'icon.png'));
  const { icns, ico } = makeIcons(input);
  assert.equal(icns.toString('ascii', 0, 4), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 5);
  assert.equal(require('resedit').Data.IconFile.from(ico).icons.length, 5);
});
