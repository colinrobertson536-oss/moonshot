// The public signaling identifier and the snapshot key use separate domains.
// A room code is a bearer secret. Never send it to the signaling service.
(() => {
  'use strict';
  const text = new TextEncoder();
  const domain = text.encode('Moonshot/rooms/v1');
  const aad = text.encode('Moonshot/rooms/v1/odds');
  const prefix = 'M1.';
  const maxBytes = 1024 * 1024;
  const maxWire = prefix.length + 4 * Math.ceil((maxBytes + 12 + 16) / 3);
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  const random = length => globalThis.crypto.getRandomValues(new Uint8Array(length));
  const code = () => hex(random(16));

  async function derive(input) {
    const token = typeof input === 'string' ? input.trim().toLowerCase() : '';
    if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Paste the full 32-character room code.');
    const { subtle } = globalThis.crypto;
    const hash = await subtle.digest('SHA-256', text.encode('Moonshot/rooms/v1/peer/' + token));
    const id = 'ms1' + hex(new Uint8Array(hash, 0, 24));
    const secret = await subtle.importKey('raw', text.encode(token), 'HKDF', false, ['deriveKey']);
    const key = await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: domain, info: aad }, secret,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
    );
    return { id, key };
  }

  const invalid = () => { throw new Error('Invalid room odds snapshot.'); };
  const tooBig = () => { throw new Error('Room snapshot too large. Select fewer leagues or books.'); };
  function label(value, limit) {
    if (typeof value !== 'string' || !value || value.length > limit || value !== value.trim() ||
      /[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value)) invalid();
    return value;
  }
  function record(value) {
    return value !== null && typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  }

  // Project onto the same restricted schema at both boundaries. Only copy
  // primitives and freshly built arrays/objects, never a provider response,
  // arbitrary object properties, original event IDs or private app settings.
  function snapshot(events, kind, updatedAt) {
    if (kind !== 'Live') invalid();
    const age = Date.now() - updatedAt;
    if (!Number.isSafeInteger(updatedAt) || age > 30 * 60000 || age < -5 * 60000) {
      throw new Error('Room odds are stale or the clocks disagree. Refresh the host snapshot.');
    }
    if (!Array.isArray(events) || events.length === 0) invalid();
    if (events.length > 1000) tooBig();
    const ids = new Set(), allBooks = new Set();
    let quotes = 0;
    const rows = Array.from(events, (e, i) => {
      if (!record(e) || typeof e.id !== 'string' || !e.id.trim() || ids.has(e.id) ||
        !Array.isArray(e.outcomes) || ![2, 3].includes(e.outcomes.length) || !record(e.odds)) invalid();
      ids.add(e.id);
      const outcomes = Array.from(e.outcomes, name => label(name, 160));
      if (new Set(outcomes).size !== outcomes.length || outcomes.slice(0, 2).includes('Draw') ||
        (outcomes.length === 3 && outcomes[2] !== 'Draw')) invalid();
      const sport = label(e.sport, 120), league = label(e.league, 160);
      const start = label(e.start, 24);
      if (!Number.isFinite(Date.parse(start)) || new Date(start).toISOString() !== start) invalid();
      const title = outcomes[0] + ' vs ' + outcomes[1];
      const names = Object.keys(e.odds);
      if (!names.length) invalid();
      quotes += names.length;
      if (names.length > 50 || quotes > 20000) tooBig();
      const odds = {};
      for (const name of names) {
        label(name, 160);
        if (Object.hasOwn(Object.prototype, name) || /^(?:prototype|api[-_ ]?key|token|password|secret)$/i.test(name)) invalid();
        allBooks.add(name);
        if (allBooks.size > 100) tooBig();
        const prices = e.odds[name];
        if (!Array.isArray(prices) || prices.length !== outcomes.length) invalid();
        odds[name] = Array.from(prices, p => {
          if (!Number.isFinite(p) || p <= 1 || p > 100001) invalid();
          return p;
        });
      }
      return { id: 'e' + (i + 1), sport, league, title, start, outcomes, odds,
        ...(Number.isSafeInteger(e.priceTime)?{priceTime:e.priceTime}:{}) };
    });
    return { events: rows, kind, updatedAt };
  }

  function pack(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return prefix + btoa(binary);
  }

  async function seal(key, events, kind, updatedAt) {
    const body = text.encode(JSON.stringify(snapshot(events, kind, updatedAt)));
    if (body.length > maxBytes) tooBig();
    const iv = random(12);
    const cipher = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key, body
    );
    const wire = new Uint8Array(12 + cipher.byteLength);
    wire.set(iv);
    wire.set(new Uint8Array(cipher), 12);
    return pack(wire);
  }

  // The connection owner must also require strictly increasing updatedAt
  // values after each successful open, including concurrently received frames.
  async function open(key, message) {
    if (typeof message !== 'string' || !message.startsWith(prefix)) invalid();
    if (message.length > maxWire) tooBig();
    let parsed;
    try {
      const wire = Uint8Array.from(atob(message.slice(prefix.length)), c => c.charCodeAt(0));
      if (wire.length < 29 || wire.length > maxBytes + 28 || pack(wire) !== message) invalid();
      const body = await globalThis.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: wire.subarray(0, 12), additionalData: aad, tagLength: 128 },
        key, wire.subarray(12)
      );
      parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    } catch {
      throw new Error('Could not verify room data. Check the room code.');
    }
    return snapshot(parsed?.events, parsed?.kind, parsed?.updatedAt);
  }
  globalThis.RoomCodec = Object.freeze({ code, derive, seal, open, snapshot });
})();
