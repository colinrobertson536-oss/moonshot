'use strict';
const { PNG } = require('pngjs');

function downsample(original, size) {
  const step = original.width / size;
  const pixels = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, alpha = 0;
      for (let dy = 0; dy < step; dy++) {
        for (let dx = 0; dx < step; dx++) {
          const off = ((y * step + dy) * original.width + x * step + dx) * 4;
          const a = original.data[off + 3];
          alpha += a;
          r += original.data[off] * a;
          g += original.data[off + 1] * a;
          b += original.data[off + 2] * a;
        }
      }
      const at = (y * size + x) * 4;
      if (alpha) {
        pixels.data[at] = Math.round(r / alpha);
        pixels.data[at + 1] = Math.round(g / alpha);
        pixels.data[at + 2] = Math.round(b / alpha);
      }
      pixels.data[at + 3] = Math.round(alpha / (step * step));
    }
  }
  return PNG.sync.write(pixels);
}

function makeIcons(source) {
  const image = PNG.sync.read(source);
  if (image.width !== 1024 || image.height !== 1024) throw new Error('Expected a 1024px square app icon.');
  const png = { 1024: source };
  for (const size of [16, 32, 64, 128, 256, 512]) png[size] = downsample(image, size);
  function chunk(type, data) {
    const head = Buffer.alloc(8);
    head.write(type);
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  }
  const sizes = { icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024 };
  const icns = chunk('icns', Buffer.concat(Object.entries(sizes).map(([id, size]) => chunk(id, png[size]))));
  const win = [16, 32, 64, 128, 256];
  const table = Buffer.alloc(6 + 16 * win.length);
  table.writeUInt16LE(1, 2);
  table.writeUInt16LE(win.length, 4);
  let offset = table.length;
  win.forEach((size, i) => {
    const row = 6 + i * 16;
    table[row] = table[row + 1] = size & 255;
    table.writeUInt16LE(1, row + 4);
    table.writeUInt16LE(32, row + 6);
    table.writeUInt32LE(png[size].length, row + 8);
    table.writeUInt32LE(offset, row + 12);
    offset += png[size].length;
  });
  return { icns, ico: Buffer.concat([table, ...win.map(size => png[size])]) };
}

module.exports = { makeIcons };
