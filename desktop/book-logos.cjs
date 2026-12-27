'use strict';
// Sportsbook logos: each book's site icon, fetched once through Google's
// favicon service and saved under the profile. Only the fixed list of
// sportsbook domains below is ever requested.
const fs = require('node:fs');
const path = require('node:path');

const DOMAINS = [
  [/^draftkings/i, 'draftkings.com'], [/^fanduel/i, 'fanduel.com'], [/^betmgm/i, 'betmgm.com'],
  [/^caesars|^william hill/i, 'caesars.com'], [/^betrivers/i, 'betrivers.com'], [/^(?:espn ?bet|thescore)/i, 'thescore.bet'],
  [/^fanatics/i, 'fanatics.com'], [/^hard ?rock/i, 'hardrock.bet'], [/^betonline/i, 'betonline.ag'],
  [/^bovada/i, 'bovada.lv'], [/^mybookie/i, 'mybookie.ag'], [/^betus/i, 'betus.com.pa'],
  [/^bally/i, 'ballybet.com'], [/^betparx/i, 'betparx.com'], [/^fliff/i, 'getfliff.com'], [/^bet365/i, 'bet365.com'],
  [/^pointsbet/i, 'pointsbet.com'], [/^unibet/i, 'unibet.com'], [/^wynn/i, 'wynnbet.com'], [/^betway/i, 'betway.com'],
  [/^superbook/i, 'superbook.com'], [/^circa/i, 'circasports.com'], [/^betfred/i, 'betfred.com'], [/^rebet/i, 'rebet.app'],
  [/^betanything/i, 'betanything.com'], [/^williamhill/i, 'caesars.com'], [/^betsson/i, 'betsson.com'],
  [/^pinnacle/i, 'pinnacle.com'], [/^ladbrokes/i, 'ladbrokes.com'], [/^sportsbet/i, 'sportsbet.com.au'], [/^tab\b/i, 'tab.com.au'],
  [/^888/i, '888sport.com'], [/^paddy/i, 'paddypower.com'], [/^sky ?bet/i, 'skybet.com'], [/^coral/i, 'coral.co.uk'],
  [/^bwin/i, 'bwin.com'], [/^marathon/i, 'marathonbet.com'], [/^everygame/i, 'everygame.eu'], [/^gtbets/i, 'gtbets.eu']
];
const MAX_BYTES = 60000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPG = Buffer.from([0xff, 0xd8, 0xff]);

const domainFor = name => typeof name === 'string' && name.length < 80 ? (DOMAINS.find(([re]) => re.test(name.trim())) || [])[1] || null : null;

function image(bytes) {
  if (!bytes || bytes.length < 50 || bytes.length > MAX_BYTES) return null;
  if (bytes.subarray(0, 4).equals(PNG)) return 'image/png';
  if (bytes.subarray(0, 3).equals(JPG)) return 'image/jpeg';
  return null;
}

async function download(domain, send) {
  const r = await send('https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(domain), {
    method: 'GET', credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12000)});
  if (!r.ok) { await r.body?.cancel?.(); throw new Error('No logo'); }
  const bytes = Buffer.from(await r.arrayBuffer());
  if (!image(bytes)) throw new Error('No logo');
  return bytes;
}

// Returns {bookName: dataURL} for every book with a known site.
async function bookLogos(profile, names, send = fetch) {
  if (!Array.isArray(names)) throw new Error('Invalid logo request.');
  const dir = path.join(profile, 'book-logos');
  fs.mkdirSync(dir, {recursive: true});
  const out = {};
  const byDomain = new Map();
  for (const n of [...new Set(names.slice(0, 80))]) { const d = domainFor(n); if (d) byDomain.set(d, [...(byDomain.get(d) || []), n]); }
  await Promise.allSettled([...byDomain].map(async ([domain, list]) => {
    const file = path.join(dir, domain.replace(/[^a-z0-9.-]/gi, '_') + '.img');
    let bytes;
    try { bytes = fs.readFileSync(file); } catch {}
    if (!image(bytes)) { bytes = await download(domain, send); fs.writeFileSync(file, bytes); }
    const url = 'data:' + image(bytes) + ';base64,' + bytes.toString('base64');
    for (const n of list) out[n] = url;
  }));
  return out;
}

module.exports = {bookLogos, domainFor};
