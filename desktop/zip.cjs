'use strict';

// Work with already-compressed, SHA-256 verified Electron archives only.
// Patching ZIP entries in memory preserves Mac symlinks and Unix executable
// bits on Windows without requiring administrator rights or a Mac SDK.
const { crc32, deflateRawSync, inflateRawSync } = require('node:zlib');
const assert = require('node:assert/strict');

function readZip(input) {
  const end = input.subarray(-22);
  assert.equal(end.readUInt32LE(0), 0x06054b50, 'Expected a standard ZIP without a comment');
  const count = end.readUInt16LE(10);
  let cursor = end.readUInt32LE(16);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    const header = input.subarray(cursor, cursor + 46);
    assert.equal(header.readUInt32LE(0), 0x02014b50);
    assert.equal(header.readUInt16LE(8) & ~0x800, 0, 'Unsupported ZIP flags');
    const method = header.readUInt16LE(10);
    assert.ok(method === 0 || method === 8);
    const size = header.readUInt32LE(24);
    const checksum = header.readUInt32LE(16);
    const mode = header.readUInt16LE(40);
    const nameLength = header.readUInt16LE(28);
    const name = input.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    const local = header.readUInt32LE(42);
    assert.equal(input.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + input.readUInt16LE(local + 26) + input.readUInt16LE(local + 28);
    const raw = input.subarray(start, start + header.readUInt32LE(20));
    entries.set(name, { raw, method, size, checksum, mode });
    cursor += 46 + nameLength + header.readUInt16LE(30) + header.readUInt16LE(32);
  }
  return entries;
}

function unpack(entry) {
  const data = entry.method === 0 ? entry.raw : inflateRawSync(entry.raw);
  assert.equal(data.byteLength, entry.size);
  assert.equal(crc32(data), entry.checksum);
  return data;
}

function pack(bytes, mode = 0o100644) {
  const data = Buffer.from(bytes);
  const method = data.length && (mode & 0o170000) !== 0o120000 ? 8 : 0;
  const raw = method ? deflateRawSync(data, { level: 5 }) : data;
  return { raw, method, mode, checksum: crc32(data), size: data.length };
}

function writeZip(entries) {
  const files = [], index = [];
  let offset = 0, indexSize = 0;
  for (const [key, entry] of entries) {
    const name = Buffer.from(key);
    const { raw, method, checksum, size, mode } = entry;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(33, 12); // Jan 1 1980, reproducible DOS date
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(raw.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(0x031e, 4); // UNIX, preserving symlinks +x
    local.copy(record, 6, 4);
    if (key.endsWith('/')) record.writeUInt16LE(16, 38);
    record.writeUInt16LE(mode, 40);
    record.writeUInt32LE(offset, 42);
    files.push(local, name, raw);
    index.push(record, name);
    offset += local.length + name.length + raw.length;
    indexSize += record.length + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.size, 8);
  end.writeUInt16LE(entries.size, 10);
  end.writeUInt32LE(indexSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...index, end]);
}

module.exports = { readZip, writeZip, pack, unpack };
