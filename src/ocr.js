// Local screenshot reading. No image, extracted text or model is persisted.
;(() => {
  'use strict';
  const runtime = 'MOON_OCR_RUNTIME';
  const badImage = 'Choose a valid PNG, JPEG or WebP screenshot.';
  const failed = 'The image could not be read locally. Try a sharper crop or enter the picks manually.';
  let busy = false;

  // Check dimensions before asking a decoder to allocate the full bitmap.
  function dimensions(bytes) {
    const view = new DataView(bytes);
    const u16 = off => view.getUint16(off);
    const tag = off => view.getUint32(off);
    if (view.byteLength < 30) return null;
    if (tag(0) === 0x89504e47 && tag(4) === 0x0d0a1a0a && tag(12) === 0x49484452) {
      return [tag(16), tag(20)];
    }
    if (u16(0) === 0xffd8) {
      let off = 2;
      while (off + 9 <= view.byteLength && view.getUint8(off) === 0xff) {
        const marker = view.getUint8(off + 1);
        if (marker === 0xff) { off++; continue; }
        if ([0xc0, 0xc1, 0xc2].includes(marker)) return [u16(off + 7), u16(off + 5)];
        const n = u16(off + 2);
        if (marker === 0xda || n < 2) break;
        off += 2 + n;
      }
    }
    if (tag(0) === 0x52494646 && tag(8) === 0x57454250) {
      const type = tag(12);
      if (type === 0x56503858) return [24, 27].map(i => 1 + view.getUint16(i, true) + view.getUint8(i + 2) * 65536);
      if (type === 0x5650384c) {
        const bits = view.getUint32(21, true);
        return [1 + (bits & 16383), 1 + ((bits >>> 14) & 16383)];
      }
      if (type === 0x56503820) return [26, 28].map(i => view.getUint16(i, true) & 16383);
    }
    return null;
  }

  function checkSize(width, height) {
    if (Math.min(width, height) < 20) throw new Error(badImage);
    if (Math.max(width, height) > 16384 || width * height > 24_000_000) {
      throw new Error('Crop this screenshot to the picks. The image limit is 24 megapixels and 16,384 pixels per side.');
    }
  }

  // Estimate the paper color separately for each scan line. This handles
  // white and dark slips, including light cards on dark backgrounds.
  function normalize(rgba, width, height) {
    const pixels = new Uint8Array(width * height);
    const bins = new Uint32Array(16);
    for (let y = 0; y < height; y++) {
      bins.fill(0);
      const start = y * width;
      for (let n = start; n < start + width; n++) {
        const i = n * 4;
        const luma = (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >>> 8;
        pixels[n] = luma;
        bins[luma >>> 4]++;
      }
      let median = 0, total = bins[0];
      while (total < width / 2) total += bins[++median];
      const paper = median * 16 + 8;
      for (let n = start; n < start + width; n++) {
        const difference = paper < 128 ? pixels[n] - paper : paper - pixels[n];
        pixels[n] = 255 - Math.max(0, Math.min(255, Math.round((difference - 6) * 1.65)));
      }
    }
    return pixels;
  }

  async function prepare(file) {
    if (!(file instanceof Blob) || !file.size) throw new Error(badImage);
    if (file.size > 16 * 1024 * 1024) throw new Error('Choose an image smaller than 16 MB.');
    const size = dimensions(await file.slice(0, 262144).arrayBuffer());
    if (!size) throw new Error(badImage);
    checkSize(...size);
    let image;
    try { image = await createImageBitmap(file); } catch { throw new Error(badImage); }
    const canvas = document.createElement('canvas');
    try {
      const w = image.width, h = image.height;
      checkSize(w, h);
      const scale = Math.min(2.5, 1300 / w, 5500 / h, Math.sqrt(4_500_000 / (w * h)));
      const width = canvas.width = Math.max(1, Math.round(w * scale));
      const height = canvas.height = Math.max(1, Math.round(h * scale));
      const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, width, height);
      const pixels = normalize(ctx.getImageData(0, 0, width, height).data, width, height);
      return { pixels, width, height };
    } finally {
      image.close();
      canvas.width = canvas.height = 0;
    }
  }

  // This function is serialized into a dedicated Blob worker. It receives
  // only a transferred, bounded grayscale buffer, never the original file.
  function recognize() {
    function decode(value) {
      const chars = atob(value);
      const bytes = new Uint8Array(chars.length);
      for (let i = 0; i < chars.length; i++) bytes[i] = chars.charCodeAt(i);
      return bytes;
    }
    self.onmessage = async ({ data: { pixels, width, height } }) => {
      try {
        const lib = await TesseractCore({
          wasmBinary: decode(wasmData),
          print() {}, printErr() {},
          TesseractProgress: p => self.postMessage({ progress: 25 + 0.73 * p })
        });
        lib.FS.writeFile('/eng.traineddata', decode(englishData));
        const api = new lib.TessBaseAPI();
        if (api.Init(null, 'eng', 1) !== 0) throw new Error();
        self.postMessage({ progress: 25 });
        api.SetVariable('tessedit_pageseg_mode', '6');
        const ptr = lib._malloc(pixels.length);
        if (!ptr) throw new Error();
        lib.HEAPU8.set(pixels, ptr);
        api.SetImage(ptr, width, height, 1, width);
        api.SetSourceResolution(220);
        if (api.Recognize(null) !== 0) throw new Error();
        const text = api.GetUTF8Text();
        api.End();
        lib.destroy(api);
        lib._free(ptr);
        self.postMessage({ text });
      } catch { self.postMessage({ error: true }); }
    };
  }

  window.readSlipImage = async (file, onProgress = () => {}) => {
    if (busy) throw new Error('Wait for the current screenshot to finish.');
    if (typeof Worker !== 'function' || typeof createImageBitmap !== 'function' ||
        typeof WebAssembly !== 'object') throw new Error('Use the desktop app or a current browser to read screenshots.');
    busy = true;
    let worker, workerUrl, timer, last = -1;
    function progress(value) {
      const percent = Math.max(0, Math.min(100, Math.round(value)));
      if (percent > last) {
        last = percent;
        onProgress(percent);
      }
    }
    try {
      progress(0);
      const image = await prepare(file);
      progress(10);
      const source = new Blob([runtime, '\n(', recognize.toString(), ')();'], { type: 'text/javascript' });
      workerUrl = URL.createObjectURL(source);
      worker = new Worker(workerUrl);
      const result = await new Promise((resolve, reject) => {
        const stop = () => reject(new Error(failed));
        timer = setTimeout(stop, 90000);
        worker.onerror = worker.onmessageerror = stop;
        worker.onmessage = ({ data }) => {
          if (data.error) stop();
          else if (typeof data.text === 'string') resolve(data.text.trim());
          else if (Number.isFinite(data.progress)) progress(data.progress);
        };
        worker.postMessage(image, [image.pixels.buffer]);
      });
      progress(100);
      return result;
    } finally {
      clearTimeout(timer);
      worker?.terminate();
      if (workerUrl) URL.revokeObjectURL(workerUrl);
      busy = false;
    }
  };
})();
