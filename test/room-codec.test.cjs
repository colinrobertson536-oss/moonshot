const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/odds.js');
require('../src/room-codec.js');
const { code, derive, seal, open } = globalThis.RoomCodec;
const sample = () => globalThis.MoonOdds.demo();
const keyForTest = async () => (await derive(code())).key;

test('room codes address the same peer across clients without disclosing the code', async () => {
  const token = code();
  assert.match(token, /^[0-9a-f]{32}$/);
  const host = await derive(token);
  const guest = await derive(' ' + token.toUpperCase() + ' ');
  assert.match(host.id, /^ms1[0-9a-f]{48}$/);
  assert.equal(host.id, guest.id);
  assert.ok(!host.id.includes(token));
  assert.notEqual(host.id, (await derive(code())).id);
  assert.equal(host.key.extractable, false);
  assert.equal(host.key.algorithm.name, 'AES-GCM');
  assert.equal(host.key.algorithm.length, 256);
  await assert.rejects(crypto.subtle.exportKey('raw', host.key));
  for (const bad of [null, 5, 'short', 'z'.repeat(32), token + '0']) await assert.rejects(derive(bad));
  for (const kind of ['Demo', 'Live']) {
    const events = sample(), updatedAt = Date.now();
    const packet = await seal(host.key, events, kind, updatedAt);
    assert.notEqual(packet, await seal(host.key, events, kind, updatedAt));
    assert.deepEqual(await open(guest.key, packet), {
      events: events.map((event, i) => ({ ...event, id: 'e' + (i + 1) })), kind, updatedAt
    });
  }
});

test('rejects the wrong secret, altered IV, altered ciphertext and malformed frames', async () => {
  const key = await keyForTest();
  const message = await seal(key, sample(), 'Live', Date.now());
  const flip = i => message.slice(0, i) + (message[i] === 'A' ? 'B' : 'A') + message.slice(i + 1);
  await assert.rejects(open(await keyForTest(), message), /verify/);
  for (const bad of [null, {}, '', flip(0), flip(5), flip(128), message.slice(0, -1), message + ' ', 'M1.!!!']) {
    await assert.rejects(open(key, bad));
  }
});

test('only sanitized, normalized data goes on the wire, including renamed IDs', async () => {
  const key = await keyForTest(), events = sample();
  Object.assign(events[0], { id: 'private-id', title: 'private-title', apiKey: 'private-key',
    bookmakers: [{ secret: 'private-raw' }], toJSON: () => ({ token: 'private-token' }) });
  events[0].outcomes.extra = 'private-extra';
  events[0].odds.Summit.extra = 'private-prices';
  const message = await seal(key, events, 'Demo', Date.now());
  // Inspect the authenticated plaintext directly, prior to inbound validation.
  const wire = Buffer.from(message.slice(3), 'base64');
  const params = { name: 'AES-GCM', additionalData: Buffer.from('Moonshot/rooms/v1/odds'), iv: wire.subarray(0, 12) };
  const bytes = await crypto.subtle.decrypt(params, key, wire.subarray(12));
  const plaintext = Buffer.from(bytes).toString();
  assert.doesNotMatch(plaintext, /private-|apiKey|bookmakers/);
  assert.deepEqual(JSON.parse(plaintext), await open(key, message));
});

test('validates received odds even if another room member authenticated the data', async () => {
  const key = await keyForTest();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const events = sample();
  events[0].odds.Summit[0] = -10;
  const body = JSON.stringify({ events, kind: 'Live', updatedAt: Date.now() });
  const cipher = await crypto.subtle.encrypt({
    name: 'AES-GCM', additionalData: Buffer.from('Moonshot/rooms/v1/odds'), iv
  }, key, Buffer.from(body));
  const forged = 'M1.' + Buffer.concat([iv, Buffer.from(cipher)]).toString('base64');
  await assert.rejects(open(key, forged), /Invalid/);
});

test('refuses stale, far future, imported or malformed snapshots', async () => {
  const key = await keyForTest(), now = Date.now();
  for (const date of [now - 31 * 60000, now + 6 * 60000, NaN, String(now)]) {
    await assert.rejects(seal(key, sample(), 'Demo', date), /stale/);
  }
  await seal(key, sample(), 'Live', now + 4 * 60000);
  await assert.rejects(seal(key, sample(), 'Import', now));
  const row = sample()[0];
  for (const changes of [
    { odds: {} }, { odds: { East: [1.9] } }, { odds: { East: [1, 2] } },
    { odds: { East: [Infinity, 2] } }, { odds: { East: ['2.2', 2] } },
    { odds: JSON.parse('{"__proto__":[2,3]}') }, { odds: { apiKey: [2, 3] } },
    { outcomes: ['A', 'A'] }, { league: '<script>' }, { sport: 'a'.repeat(121) },
    { start: 'invalid date' }
  ]) await assert.rejects(seal(key, [{ ...row, ...changes }], 'Live', now));
  await assert.rejects(seal(key, [row, row], 'Demo', now));
  await assert.rejects(seal(key, [], 'Demo', now));
});

test('enforces size limits before accepting or transmitting an oversized snapshot', async () => {
  const key = await keyForTest(), row = sample()[0];
  await assert.rejects(open(key, 'M1.' + 'a'.repeat(1400000)), /too large/);
  await assert.rejects(seal(key, Array(1001).fill(row), 'Live', Date.now()), /too large/);
  const large = Array.from({ length: 1000 }, (_, i) => ({
    ...row, id: String(i), outcomes: ['A'.repeat(160), 'B'.repeat(160)],
    league: '電'.repeat(160)
  }));
  await assert.rejects(seal(key, large, 'Live', Date.now()), /too large/);
});
