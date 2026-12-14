'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const test = require('node:test');
const { PNG } = require('pngjs');
const buildOCR = require('../scripts/ocr.cjs');

// Render a few 5-by-7 glyphs locally, without a screenshot, font or network.
function testPNG() {
  const glyphs = {
    T: [31,4,4,4,4,4,4], E: [31,16,16,30,16,16,31], S: [15,16,16,14,1,1,30],
    '+': [0,4,4,31,4,4,0], 1: [4,12,4,4,4,4,14],
    5: [31,16,16,30,1,1,30], 0: [14,17,17,17,17,17,14]
  };
  const image = new PNG({width: 280, height: 60});
  image.data.fill(255);
  Array.from('TEST +150').forEach((char, j) => {
    (glyphs[char] || []).forEach((row, y) => {
      for (let x = 0; x < 5; x++) {
        if (!(row & (16 >> x))) continue;
        for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) {
          const col = 10 + j * 29 + x * 5 + dx;
          const at = 4 * ((12 + y * 5 + dy) * image.width + col);
          image.data.fill(0, at, at + 3);
        }
      }
    });
  });
  return PNG.sync.write(image);
}

// Supply Canvas and Worker interfaces while running the actual bundled WASM
// and trained data. String compilation is forbidden in the worker context.
function harness() {
  const state = { decoded: 0, closed: 0, terminated: 0, revoked: 0 };
  let bitmap;
  const canvas = {
    drawImage(image) { bitmap = image; },
    fillRect() {},
    getImageData(x, y, width, height) {
      const data = new Uint8Array(width * height * 4);
      for (let i = 0; i < width * height; i++) {
        const col = Math.floor(i % width * bitmap.width / width);
        const row = Math.floor(Math.floor(i / width) * bitmap.height / height);
        const at = (row * bitmap.width + col) * 4;
        data.set(bitmap.data.subarray(at, at + 4), i * 4);
      }
      return { data };
    }
  };
  const shell = {
    window: {}, Blob, setTimeout, clearTimeout,
    URL: { createObjectURL: blob => blob, revokeObjectURL() { state.revoked++; } },
    document: { createElement: () => ({getContext: () => canvas}) },
    async createImageBitmap(file) {
      state.decoded++;
      return { ...PNG.sync.read(Buffer.from(await file.arrayBuffer())), close() { state.closed++; } };
    },
    Worker: class {
      constructor(source) { this.source = source; }
      terminate() { state.terminated++; }
      async postMessage(data) {
        try {
          const context = vm.createContext({
            self: { location: {href: 'blob:test'}, postMessage: value => this.onmessage({data: value}) },
            importScripts: assert.fail, atob, TextDecoder, TextEncoder
          }, { codeGeneration: { strings: false, wasm: true } });
          vm.runInContext(await this.source.text(), context);
          await context.self.onmessage({data});
        } catch (err) { this.onerror(err); }
      }
    }
  };
  vm.runInNewContext(buildOCR(), shell);
  return { read: shell.window.readSlipImage, state };
}

test('local LSTM recognizes light and dark screenshots and releases worker resources', async () => {
  const { read, state } = harness();
  const original = testPNG();
  const inverted = PNG.sync.read(original);
  for (let i = 0; i < inverted.data.length; i++) if (i % 4 !== 3) inverted.data[i] = 255 - inverted.data[i];
  for (const data of [original, PNG.sync.write(inverted)]) {
    const progress = [];
    const result = read(new Blob([data]), value => progress.push(value));
    await assert.rejects(read(new Blob([original])), /current screenshot/);
    assert.match(await result, /TEST \+150/i);
    assert.equal(progress[0], 0);
    assert.equal(progress.at(-1), 100);
    assert.ok(progress.every((p, i) => !i || p > progress[i - 1]));
  }
  assert.deepEqual(state, { decoded: 2, closed: 2, terminated: 2, revoked: 2 });
  assert.match(buildOCR.notices(), /Apache License/);
});

test('invalid input and oversized dimensions fail before image decode', async () => {
  const { read, state } = harness();
  await assert.rejects(read(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'])), /PNG/);
  const large = testPNG();
  large.writeUInt32BE(10000, 16);
  large.writeUInt32BE(10000, 20);
  await assert.rejects(read(new Blob([large])), /24 megapixels/);
  assert.equal(state.decoded, 0);
});
