'use strict';
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const disk = require('node:fs/promises');

const maxBytes = 8192;
const valid = value => typeof value === 'string' && /^[\x21-\x7e]{1,256}$/.test(value);
const unavailable = () => new Error('Secure key storage unavailable.');

// A path inside the current Electron profile is chosen by the main process.
// Only OS-encrypted bytes reach disk, including intermediate writes.
function providerKeyStore({profile, safeStorage, platform = process.platform, fs = disk}) {
  const file = path.join(profile, 'provider-key.bin');
  let pending = Promise.resolve();

  // A "forget" issued during a pending encryption must run after that save.
  function run(operation) {
    const result = pending.then(async () => {
      try {
        if (platform !== 'win32' && platform !== 'darwin') throw unavailable();
        return await operation();
      } catch {
        // Do not propagate platform, filesystem or credential details to IPC.
        throw unavailable();
      }
    });
    pending = result.then(() => {}, () => {});
    return result;
  }

  async function ensureEncryption() {
    if (await safeStorage.isAsyncEncryptionAvailable() !== true) throw unavailable();
  }

  async function write(value) {
    if (!valid(value)) throw unavailable();
    const bytes = await safeStorage.encryptStringAsync(value);
    if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > maxBytes ||
        bytes.equals(Buffer.from(value, 'utf8'))) throw unavailable();
    const tmp = file + '.' + randomUUID() + '.tmp';
    const handle = await fs.open(tmp, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(bytes);
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(tmp, file);
    } catch {
      await fs.unlink(tmp).catch(() => {});
      throw unavailable();
    }
    return true;
  }

  return Object.freeze({
    load: () => run(async () => {
      let info;
      try { info = await fs.lstat(file); }
      catch (err) {
        if (err.code === 'ENOENT') return '';
        throw err;
      }
      if (!info.isFile() || info.size < 1 || info.size > maxBytes) throw unavailable();
      await ensureEncryption();
      const encrypted = await fs.readFile(file);
      if (encrypted.length !== info.size) throw unavailable();
      const {result, shouldReEncrypt} = await safeStorage.decryptStringAsync(encrypted);
      if (!valid(result)) throw unavailable();
      if (shouldReEncrypt) await write(result);
      return result;
    }),
    save: value => run(async () => {
      await ensureEncryption();
      return write(value);
    }),
    clear: () => run(async () => {
      // Forgetting a key must still be possible when the keychain is locked.
      try { await fs.unlink(file); }
      catch (err) { if (err.code !== 'ENOENT') throw err; }
      return true;
    })
  });
}

function registerProviderKey(ipc, allowLocalApp, store) {
  for (const action of ['load', 'save', 'clear']) {
    ipc.handle('provider-key:' + action, async (event, value) => {
      try {
        allowLocalApp(event);
        const result = await store[action](action === 'save' ? value : undefined);
        allowLocalApp(event);
        return {ok: true, value: result};
      } catch {
        // Return an envelope instead of letting Electron log rejected handlers.
        return {ok: false};
      }
    });
  }
}

module.exports = {providerKeyStore, registerProviderKey};
