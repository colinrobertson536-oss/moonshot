'use strict';
const assert = require('node:assert/strict');
const vm = require('node:vm');
const test = require('node:test');
const { PNG } = require('pngjs');
const buildOCR = require('../scripts/ocr.cjs');

// Synthetic 1-bit PNG reading "Seattle Arc +230". No fonts, browser, network
// or user files are needed by the test runner.
const fixture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAZoAAAA8AQMAAABl+u5nAAAABlBMVEUAAAD///+l2Z/dAAAACXBIWXMAAAsTAAALEwEAmpwYAAAB2UlEQVRIie3UvYrcMBAHcJk9cHOcki7VTh4jxbKTBzOrPVw41eoR8hopHVS4yUPIuLhWJkVUCP2DvPaRBWvhrknjKYyN+OljPCOBt0crNjTFlog5tkT8n0SU70D+dTWdHvXyFXY4w9E6skKl16i+3yIvINiW66j3PE2s6BY5d9qTMevIxBv0cRnrQ8XUDeuoi7SCPIZwUFKPGYR/Ufy0IBMPSt9BjuPOPZbaMeIX/OLnhF4iQ8ssQiu9cI87bWVC3/ZCwQORISmDfgJ16b6mlZ5LhEqdDx84oaBA5NeRZUgz+EqR1iah+sdpRoFzyO1AwxASoh6h4sZHgk87tCqHgog0vlzRCB+5GcFRFHCw2ZVwPvKIW4SEesTsmeD2ooCtFF3S9JGmf+MVDCCzKO5FEcSCxIyABmiyCE+icA+v6Fo6HlECXQ5pXBg2nenCqVEWFCih8Q4yCxpwrTcPr8JdRH+6a/Z+w6DRIwgeDh5drmAbEPXdVBE0okOn3YR6+HyVm0hyuCLZo4PRfmrLAYFlrgntZ25qYytZ6tqgwaDDIaFWHPPt7oRqS/twkjvdltDodZiumlYc8xdLKGDJPXFZaycnhOI6xmfl5Dp6c2xoji0Rc2yJmON9ifgL7Nonx1U/uvEAAAAASUVORK5CYII=',
  'base64'
);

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
  const inverted = PNG.sync.read(fixture);
  for (let i = 0; i < inverted.data.length; i++) if (i % 4 !== 3) inverted.data[i] = 255 - inverted.data[i];
  for (const data of [fixture, PNG.sync.write(inverted)]) {
    const progress = [];
    const result = read(new Blob([data]), value => progress.push(value));
    await assert.rejects(read(new Blob([fixture])), /current screenshot/);
    assert.match(await result, /Seattle Arc \+230/i);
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
  const large = Buffer.from(fixture);
  large.writeUInt32BE(10000, 16);
  large.writeUInt32BE(10000, 20);
  await assert.rejects(read(new Blob([large])), /24 megapixels/);
  assert.equal(state.decoded, 0);
});
