const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
require('../src/odds.js');
require('../src/room-codec.js');
require('../src/rooms.js');
require('../src/engine.js');

// In-memory signaling and ordered links. Keep the real encryption, parsing,
// freshness checks, chunk framing and room state machine under test.
function network(t) {
  const peers = new Map(), work = [];
  class Link extends EventEmitter {
    constructor(opts) {
      super();
      Object.assign(this, opts);
      this.open = false;
      this.sent = [];
    }
    send(part) {
      assert.ok(this.open, 'send on closed channel');
      this.sent.push(part);
      for (const listener of this.remote.listeners('data')) work.push(listener(part));
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.emit('close');
      this.remote.close();
    }
  }
  class Peer extends EventEmitter {
    constructor(id, options) {
      super();
      this.id = id;
      this.options = options;
      this.links = [];
      peers.set(id, this);
    }
    connect(id, opts) {
      const receiver = peers.get(id);
      if (!receiver) return null;
      const outbound = new Link(opts), inbound = new Link(opts);
      outbound.remote = inbound;
      inbound.remote = outbound;
      this.links.push(outbound);
      receiver.links.push(inbound);
      receiver.emit('connection', inbound);
      return outbound;
    }
    destroy() {
      peers.delete(this.id);
      for (const link of this.links) link.close();
    }
  }
  function client() {
    const changes = [], snapshots = [], stops = [];
    const room = MoonRooms.create({
      onChange: state => changes.push(state), onSnapshot: data => snapshots.push(data),
      onStop: (reason, role) => stops.push({ reason, role })
    }, Peer);
    t.after(() => room.end());
    return { ...room, changes, snapshots, stops };
  }
  async function flush() {
    while (work.length) await Promise.all(work.splice(0));
  }
  async function host(events = MoonOdds.demo(), kind = 'Demo') {
    const room = client();
    const initial = { events, kind, updatedAt: Date.now() - 10000 };
    await room.host(initial);
    const peer = [...peers.values()].at(-1);
    peer.emit('open', peer.id);
    return { ...room, initial, peer };
  }
  async function join(host) {
    const guest = client();
    await guest.join(' ' + host.status().code.toUpperCase() + ' ');
    const peer = [...peers.values()].at(-1);
    peer.emit('open', peer.id);
    const link = peer.links[0];
    link.open = link.remote.open = true;
    link.emit('open');
    link.remote.emit('open');
    await flush();
    return { ...guest, peer, link };
  }
  return { client, host, join, flush, peers };
}

test('one host request per refresh reprices the optimizer for all guests without transmitting the key', async t => {
  const net = network(t);
  const original = globalThis.moonFetch;
  t.after(() => { globalThis.moonFetch = original; });
  const secret = 'test-host-credential';
  let requests = 0;
  const league = 'mma_mixed_martial_arts';
  globalThis.moonFetch = async (url, options) => {
    assert.equal(options.headers['x-api-key'], secret);
    assert.ok(!url.includes(secret));
    requests++;
    const data = [1,2].map(i => ({
      id: 'original-' + i, sport_key: league, sport_title: 'MMA', home_team:'A'+i, away_team:'B'+i,
      commence_time: new Date(Date.now()+3600000).toISOString(),
      bookmakers: [{key:'example', title:'Example', markets:[{key:'h2h', outcomes:[
        {name:'A'+i, price:requests+1}, {name:'B'+i, price:1.5}
      ]}]}]
    }));
    return {status:200, ok:true, remaining:20, data, privateMetadata:secret};
  };
  const fetchHost = () => MoonOdds.live(secret,[league],['us']);
  const host = await net.host((await fetchHost()).events,'Live');
  const a = await net.join(host), b = await net.join(host);
  const price = guest => MoonEngine.search(guest.snapshots.at(-1).events,{stake:30,maxLegs:2}).peak.gross;
  assert.equal(price(a),120);
  assert.equal(price(b),120);
  assert.equal(requests,1);
  await host.update((await fetchHost()).events,'Live',Date.now());
  await net.flush();
  for (const guest of [a,b]) {
    assert.equal(guest.snapshots.at(-1).kind,'Live');
    assert.equal(price(guest),270);
    assert.ok(!JSON.stringify(guest.snapshots).includes(secret));
    assert.ok(!JSON.stringify(guest.snapshots).includes('original-'));
  }
  assert.equal(requests,2);
});

test('host publishes chunked encrypted snapshots, refreshes guests, and serves the latest to late joiners', async t => {
  const net = network(t);
  const base = MoonOdds.demo();
  const events = Array.from({ length: 90 }, (_, i) => ({ ...base[i % base.length], id: 'provider-' + i }));
  const host = await net.host(events);
  const first = await net.join(host);
  const chunks = first.link.remote.sent;
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(part => part.length <= 12001));
  assert.ok(chunks.slice(0, -1).every(part => part.startsWith('+')));
  assert.equal(chunks.at(-1)[0], '!');
  assert.equal(first.snapshots.length, 1);
  assert.equal(first.snapshots[0].events.length, events.length);
  assert.deepEqual(first.snapshots[0].events.at(-1).odds, events.at(-1).odds);
  assert.ok(first.status().connected);
  assert.equal(host.status().count, 1);
  assert.equal(host.peer.options.secure, true);
  assert.ok(!host.peer.id.includes(host.status().code));
  assert.ok(!first.peer.id.includes(host.status().code));
  const next = host.initial.updatedAt + 1000;
  await host.update(base, 'Demo', next);
  await net.flush();
  const second = await net.join(host);
  assert.equal(first.snapshots.length, 2);
  assert.equal(second.snapshots.length, 1);
  assert.deepEqual(first.snapshots.at(-1), second.snapshots[0]);
  assert.equal(second.snapshots[0].updatedAt, next);
  assert.equal(host.status().count, 2);
  first.end();
  assert.equal(host.status().count, 1);
  host.end();
  assert.equal(second.status(), null);
  assert.match(second.stops[0].reason, /disconnected/i);
  assert.equal(net.peers.size, 0);
});

test('older host updates and repeated, delayed or concurrent guest frames never roll prices back', async t => {
  const net = network(t), host = await net.host(), guest = await net.join(host);
  const sender = guest.link.remote;
  const initial = sender.sent.slice();
  const { events, kind, updatedAt } = host.initial;
  await host.update(events, kind, updatedAt + 1000);
  await net.flush();
  const count = sender.sent.length;
  await host.update(events, kind, updatedAt + 500);
  await host.update(events, kind, updatedAt + 1000);
  assert.equal(sender.sent.length, count);
  initial.forEach(part => sender.send(part));
  await net.flush();
  assert.equal(guest.snapshots.length, 2);
  const { key } = await RoomCodec.derive(host.status().code);
  const future = '!' + await RoomCodec.seal(key, events, kind, updatedAt + 2000);
  sender.send(future);
  sender.send(future);
  await net.flush();
  assert.deepEqual(guest.snapshots.map(s => s.updatedAt), [updatedAt, updatedAt + 1000, updatedAt + 2000]);
});

test('guests cannot request updates or push commands to the host', async t => {
  const net = network(t), host = await net.host(), guest = await net.join(host);
  const other = await net.join(host);
  await guest.update(MoonOdds.demo(), 'Live', Date.now());
  assert.deepEqual(guest.link.sent, []);
  guest.link.send('refresh');
  await net.flush();
  assert.equal(guest.status(), null);
  assert.equal(host.status().count, 1);
  assert.equal(other.snapshots.length, 1);
  assert.deepEqual(host.snapshots, []);
  assert.ok(host.status().connected);
});

test('rooms stay on their original source and release guest slots on departure', async t => {
  const net = network(t), host = await net.host(), guests = [];
  for (let i = 0; i < 8; i++) guests.push(await net.join(host));
  const ninth = await net.join(host);
  assert.equal(ninth.status(), null);
  assert.deepEqual(ninth.snapshots, []);
  assert.equal(host.status().count, 8);
  await assert.rejects(host.update(MoonOdds.demo(), 'Live', Date.now()), /source/i);
  const { key } = await RoomCodec.derive(host.status().code);
  guests[0].link.remote.send('!' + await RoomCodec.seal(key, MoonOdds.demo(), 'Live', Date.now()));
  await net.flush();
  assert.equal(guests[0].status(), null);
  assert.equal(guests[0].snapshots.length, 1);
  assert.equal(host.status().count, 7);
  const replacement = await net.join(host);
  assert.equal(replacement.snapshots[0].kind, 'Demo');
  assert.equal(host.status().count, 8);
});

test('a stale authenticated frame is rejected and malformed chunks fail closed', async t => {
  const net = network(t), host = await net.host();
  for (const part of ['x', {}, '+' + 'a'.repeat(12001), '!M1.tampered']) {
    const guest = await net.join(host);
    guest.link.remote.send(part);
    await net.flush();
    assert.equal(guest.status(), null);
    assert.equal(guest.snapshots.length, 1);
    assert.equal(host.status().count, 0);
  }
  const guest = await net.join(host);
  const { key } = await RoomCodec.derive(host.status().code);
  const now = Date.now();
  const sealed = await RoomCodec.seal(key, MoonOdds.demo(), 'Demo', now);
  t.mock.method(Date, 'now', () => now + 31 * 60000);
  guest.link.remote.send('!' + sealed);
  await net.flush();
  assert.equal(guest.status(), null);
  assert.match(guest.stops[0].reason, /fresh|expired/i);
  assert.equal(guest.snapshots.length, 1);
});

test('rejects invalid invite codes, handles signaling failures and tears down a pending join', async t => {
  const net = network(t), guest = net.client();
  await guest.join('incomplete');
  assert.equal(guest.status(), null);
  assert.equal(net.peers.size, 0);
  await guest.join(RoomCodec.code());
  const pending = [...net.peers.values()][0];
  pending.emit('error', { type: 'peer-unavailable' });
  assert.match(guest.stops.at(-1).reason, /unavailable/i);
  await guest.join(RoomCodec.code());
  const failing = [...net.peers.values()][0];
  failing.connect = () => { throw new Error('WebRTC not supported'); };
  failing.emit('open');
  assert.equal(guest.status(), null);
  assert.match(guest.stops.at(-1).reason, /could not connect/i);
  const host = await net.host();
  await assert.rejects(host.join(host.status().code), /leave/i);
  const join = guest.join(host.status().code);
  guest.end();
  await join;
  assert.equal(net.peers.size, 1);
  const joined = await net.join(host);
  host.peer.emit('disconnected');
  assert.equal(host.status(), null);
  assert.equal(joined.status(), null);
  assert.equal(net.peers.size, 0);
});
