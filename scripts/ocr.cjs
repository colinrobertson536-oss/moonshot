'use strict';

// Generate the OCR worker from local, lockfile-pinned assets. Its JS source
// lives inside a string in the app and executes only on an explicit import.
const fs = require('node:fs');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name));
const text = name => read(name).toString('utf8').replace(/\r\n/g, '\n');
const core = 'node_modules/tesseract.js-core/';
const data = 'node_modules/@tesseract.js-data/eng/';

function buildOCR() {
  const wasm = read(core + 'tesseract-core-lstm.wasm');
  const language = gunzipSync(read(data + '4.0.0_best_int/eng.traineddata.gz'));
  const code = [
    text(core + 'tesseract-core-lstm.js'),
    'const wasmData = ' + JSON.stringify(wasm.toString('base64')) + ';',
    'const englishData = ' + JSON.stringify(language.toString('base64')) + ';'
  ].join('\n');
  return text('src/ocr.js').replace("'MOON_OCR_RUNTIME'", () => JSON.stringify(code));
}

buildOCR.notices = () => [
  'Tesseract.js Core 6.0.0 and Tesseract English recognition data',
  'https://github.com/naptha/tesseract.js-core',
  'https://github.com/tesseract-ocr/tesseract',
  text(core + 'LICENSE'),
  '@tesseract.js-data/eng 1.0.0 (4.0.0_best_int, MIT) — Balearica and Jerome Wu',
  'https://github.com/naptha/tessdata',
  'Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:',
  'The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.',
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.'
].join('\n\n');

module.exports = buildOCR;
