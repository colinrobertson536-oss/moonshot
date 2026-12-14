'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { providerKeyStore, registerProviderKey } = require('../desktop/provider-key.cjs');

// Nothing in this suite reads the user's profile or invokes the OS keychain.
const dummy = 'example-private-key-12345';
const failed = /^Error: Secure key storage unavailable\.$/;
const absent = () => Object.assign(new Error('missing'), {code: 'ENOENT'});

function fakeProfile(platform = 'win32') {
  const profile = 'in-memory-profile';
  const file = path.join(profile, 'provider-key.bin');
  const files = new Map(), tokens = new Map(), writes = [];
  const fs = {
    async lstat(name) {
      if (!files.has(name)) throw absent();
      return {size: files.get(name).length, isFile: () => true};
    },
    async readFile(name) {
      if (!files.has(name)) throw absent();
      return Buffer.from(files.get(name));
    },
    async open(name, flags, mode) {
      assert.equal(flags, 'wx');
      assert.equal(mode, 0o600);
      assert.equal(files.has(name), false);
      return {
        async writeFile(bytes) {
          writes.push(Buffer.from(bytes));
          files.set(name, Buffer.from(bytes));
        },
        async sync() {},
        async close() {}
      };
    },
    async rename(name, dest) {
      const value = files.get(name);
      if (!value) throw absent();
      files.set(dest, value);
      files.delete(name);
    },
    async unlink(name) { if (!files.delete(name)) throw absent(); }
  };
  const safeStorage = {
    available: true, rotate: false,
    async isAsyncEncryptionAvailable() { return this.available; },
    async encryptStringAsync(key) {
      const tag = 'opaque-token-' + tokens.size;
      tokens.set(tag, key);
      return Buffer.from(tag);
    },
    async decryptStringAsync(bytes) {
      const result = tokens.get(bytes.toString());
      if (!result) throw new Error('Native error containing ' + dummy);
      return {result, shouldReEncrypt: this.rotate};
    }
  };
  const open = () => providerKeyStore({profile, safeStorage, platform, fs});
  return {fs, file, files, writes, safeStorage, open, store: open()};
}

for (const platform of ['win32', 'darwin']) {
  test(platform + ' remembers only encrypted bytes across launches and handles OS key rotation', async () => {
    const {open, store, files, writes, safeStorage, file} = fakeProfile(platform);
    assert.equal(await store.load(), '');
    assert.equal(await store.save(dummy), true);
    assert.deepEqual([...files.keys()], [file]);
    assert.equal(await open().load(), dummy);
    safeStorage.rotate = true;
    assert.equal(await open().load(), dummy);
    assert.equal(writes.length, 2);
    assert.notDeepEqual(writes[0], writes[1]);
    assert.ok(writes.every(b => !b.includes(dummy)));
    safeStorage.available = false;
    await assert.rejects(store.load(), failed);
    assert.equal(await store.clear(), true);
    assert.equal(await store.clear(), true);
    assert.equal(files.size, 0);
    assert.equal(await open().load(), '');
  });
}

test('unavailable encryption, malformed input and damaged ciphertext fail without disclosing data', async () => {
  const {store, safeStorage, files, file, writes} = fakeProfile();
  safeStorage.available = false;
  await assert.rejects(store.save(dummy), failed);
  safeStorage.available = true;
  for (const invalid of ['', null, {}, 'a\nb', 'x'.repeat(257)]) {
    await assert.rejects(store.save(invalid), failed);
  }
  await assert.rejects(fakeProfile('linux').store.save(dummy), failed);
  safeStorage.encryptStringAsync = async value => Buffer.from(value);
  await assert.rejects(store.save(dummy), failed);
  assert.equal(writes.length, 0);
  for (const bytes of [Buffer.from('invalid'), Buffer.alloc(8193), Buffer.alloc(0)]) {
    files.set(file, bytes);
    await assert.rejects(store.load(), failed);
  }
});

test('failed replacements preserve the old credential and concurrent clear cannot be undone by a slow save', async () => {
  const {store, fs, files} = fakeProfile();
  await store.save(dummy);
  const rename = fs.rename;
  fs.rename = async () => { throw new Error('private path: ' + dummy); };
  await assert.rejects(store.save('replacement-key'), failed);
  assert.equal(await store.load(), dummy);
  assert.equal(files.size, 1);
  fs.rename = rename;
  const queued = [store.save('replacement-key'), store.clear(), store.load()];
  assert.deepEqual(await Promise.all(queued), [true, true, '']);
  assert.equal(files.size, 0);
});

test('preload exposes three operations, validates the caller and rejects generically across IPC', async () => {
  const {store, files, safeStorage} = fakeProfile();
  const handlers = new Map();
  let trusted = true, checks = 0;
  registerProviderKey({handle: (name, cb) => handlers.set(name, cb)}, () => {
    checks++;
    if (!trusted) throw new Error(dummy);
  }, store);
  const exposed = {};
  const electron = {
    contextBridge: {exposeInMainWorld(name, api) { exposed[name] = api; }},
    ipcRenderer: {invoke: (name, value) => handlers.get(name)({}, value)}
  };
  const preload = readFileSync(path.join(__dirname, '../desktop/preload.cjs'), 'utf8');
  vm.runInNewContext(preload, {require(name) { assert.equal(name, 'electron'); return electron; }});
  const api = exposed.moonKey;
  assert.deepEqual(Object.keys(api).sort(), ['clear', 'load', 'save']);
  assert.equal(await api.save(dummy), true);
  assert.equal(await api.load(), dummy);
  assert.equal(checks, 4);
  trusted = false;
  await assert.rejects(api.load(), failed);
  await assert.rejects(api.clear(), failed);
  await assert.rejects(api.save('other'), failed);
  assert.equal(files.size, 1);
  trusted = true;
  const decrypt = safeStorage.decryptStringAsync;
  safeStorage.decryptStringAsync = bytes => {
    trusted = false;
    return decrypt.call(safeStorage, bytes);
  };
  await assert.rejects(api.load(), failed);
  trusted = true;
  assert.equal(await api.clear(), true);
});
