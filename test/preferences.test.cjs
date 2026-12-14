'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
require('../src/preferences.js');
const { areas, read, write, partition } = globalThis.MoonPreferences;
const key = 'moonshot.odds.preferences.v1';
const defaults = { leagues: [], region: 'us', autoLoad: true };
const picks = { leagues: ['mma_mixed_martial_arts', 'basketball_ncaab'], region: 'us,us2', autoLoad: false };

function storage() {
  const entries = new Map();
  return {
    entries,
    getItem: name => entries.get(name) ?? null,
    setItem: (name, value) => entries.set(name, value)
  };
}

test('a fresh profile selects no leagues and does not share state with other profiles', () => {
  const store = storage();
  assert.deepEqual(read(store), defaults);
  read(store).leagues.push('basketball_ncaab');
  assert.deepEqual(read(store), defaults);
  assert.equal(store.entries.size, 0);
  assert.equal(Object.isFrozen(areas), true);
});

test('writes only league IDs, region and startup choice without touching other storage', () => {
  const store = storage();
  store.setItem('moonshot.paper.v1', 'existing');
  assert.equal(write(store, {
    ...picks, apiKey: 'private', invite: 'secret', odds: [1.4, 2.3], labels: ['Mixed Martial Arts']
  }), true);
  assert.deepEqual([...store.entries.keys()], ['moonshot.paper.v1', key]);
  assert.equal(store.getItem('moonshot.paper.v1'), 'existing');
  assert.deepEqual(JSON.parse(store.getItem(key)), picks);
  const restored = read(store);
  assert.deepEqual(restored, picks);
  restored.leagues.pop();
  assert.deepEqual(read(store), picks);
  assert.equal(write(store, defaults), true);
  assert.deepEqual(read(store), defaults);
});

test('supports exactly the picker regions and up to 20 league keys', () => {
  const store = storage();
  const leagues = Array.from({ length: 20 }, (_, i) => 'league_' + i);
  for (const region of ['us', 'us,us2', 'uk', 'au', 'eu', 'ca', 'de', 'fr', 'se', 'fi']) {
    const next = { leagues, region, autoLoad: true };
    assert.equal(write(store, next), true);
    assert.deepEqual(read(store), next);
  }
});

test('invalid options cannot overwrite good settings or start a chargeable request', () => {
  const store = storage();
  for (const invalid of [
    null, {}, false, 'yes', [], { leagues: ['mma'], region: 'us' },
    { ...picks, region: 'constructor' }, { ...picks, region: ['us'] }, { ...picks, region: 'us,uk' },
    { ...picks, autoLoad: 'true' }, { ...picks, autoLoad: 0 },
    ...['mma', null, [12], [''], ['valid', 'valid'], ['_bad'], ['path/odds'], [' '],
      ['a'.repeat(121)], new Array(2), Array.from({ length: 21 }, (_, i) => 'l' + i)]
      .map(leagues => ({ ...picks, autoLoad: true, leagues }))
  ]) {
    assert.equal(write(store, picks), true);
    assert.equal(write(store, invalid), false);
    assert.deepEqual(read(store), picks);
    store.setItem(key, JSON.stringify(invalid));
    assert.deepEqual(read(store), defaults);
  }
  for (const broken of ['not json', JSON.stringify({ ...picks, extra: true })]) {
    store.setItem(key, broken);
    assert.deepEqual(read(store), defaults);
  }
});

test('unavailable storage leaves the app usable and reports a failed save', () => {
  const fail = () => { throw new Error('Storage unavailable'); };
  for (const store of [null, { getItem: fail, setItem: fail }]) {
    assert.deepEqual(read(store), defaults);
    assert.equal(write(store, picks), false);
  }
});

test('only active selections are requested, with no duplicates or substitutions', () => {
  const leagues = Object.freeze(['mma', 'nfl', 'ncaab', 'ncaaf']);
  const catalog = [{ key: 'ncaab' }, { key: 'nba' }, { key: 'mma' }, { key: 'mma' }];
  assert.deepEqual(partition(leagues, catalog), { active: ['mma', 'ncaab'], missing: ['nfl', 'ncaaf'] });
  assert.deepEqual(partition(leagues, []), { active: [], missing: leagues });
  assert.deepEqual(partition([], catalog), { active: [], missing: [] });
  assert.deepEqual(partition(leagues, [...catalog, { key: 'nfl' }]),
    { active: ['mma', 'nfl', 'ncaab'], missing: ['ncaaf'] });
});
