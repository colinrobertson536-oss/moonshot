'use strict';
// Team logos from ESPN's image server, saved under the profile so each one is
// downloaded once. The app asks for whole scoreboards' worth of teams, never
// only the teams on a ticket, and only ESPN team-logo paths are accepted.
const fs = require('node:fs');
const path = require('node:path');

const LOGO = /^https:\/\/a\.espncdn\.com\/i\/teamlogos\/([a-z0-9-]{2,24})\/500\/(?:(scoreboard)\/)?([a-z0-9_-]{1,40})\.png$/;
const MAX_URLS = 600;
const MAX_BYTES = 200000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function parse(url) {
  const m = typeof url === 'string' && url.length < 200 ? LOGO.exec(url) : null;
  if (!m) return null;
  const [, league, board, id] = m;
  const image = `/i/teamlogos/${league}/500/${board ? 'scoreboard/' : ''}${id}.png`;
  return {
    file: `${league}-${board ? 'sb-' : ''}${id}.png`,
    // ESPN's resizer serves a 64px copy, a few KB instead of a full 500px image.
    remote: 'https://a.espncdn.com/combiner/i?img=' + image + '&w=64&h=64'
  };
}

async function download(remote, send) {
  const response = await send(remote, {
    method: 'GET', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok || !/^image\/png\b/.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel?.();
    throw new Error('Not a logo.');
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES || !bytes.subarray(0, 8).equals(PNG)) throw new Error('Not a logo.');
  return bytes;
}

// Returns {url: dataURL} for every logo that could be read or downloaded.
async function logos(profile, urls, send = fetch) {
  if (!Array.isArray(urls)) throw new Error('Invalid logo request.');
  const dir = path.join(profile, 'team-logos');
  fs.mkdirSync(dir, {recursive: true});
  const jobs = [...new Set(urls.slice(0, MAX_URLS))].map(url => [url, parse(url)]).filter(([, p]) => p);
  const out = {};
  async function worker() {
    while (jobs.length) {
      const [url, {file, remote}] = jobs.shift();
      const target = path.join(dir, file);
      try {
        let bytes;
        try { bytes = fs.readFileSync(target); } catch {}
        if (!bytes || bytes.length > MAX_BYTES || !bytes.subarray(0, 8).equals(PNG)) {
          bytes = await download(remote, send);
          fs.writeFileSync(target, bytes);
        }
        out[url] = 'data:image/png;base64,' + bytes.toString('base64');
      } catch {}
    }
  }
  await Promise.all(Array.from({length: 6}, worker));
  return out;
}

module.exports = {parse, logos};
