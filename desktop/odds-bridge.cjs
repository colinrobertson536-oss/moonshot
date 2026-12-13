'use strict';

// This is the only privileged IPC surface. Never pass arbitrary renderer
// request options, query parameters, or headers to the network.
const BASE = 'https://api.the-odds-api.com/v4/sports/';
const MAX_RESPONSE = 12 * 1024 * 1024;
const regions = /^(us2?|uk|au|ca|eu|de|fi|fr|se)$/;

function endpoint(url) {
  if (typeof url !== 'string' || url.length > 512 || !url.startsWith(BASE)) return null;
  if (url === BASE) return url;
  const match = /^([a-z0-9_]{1,120})\/odds\/?\?([A-Za-z0-9_=,&%]+)$/i.exec(url.slice(BASE.length));
  if (!match) return null;
  const query = new URLSearchParams(match[2]);
  if (query.size !== 3 || query.get('markets') !== 'h2h' || query.get('oddsFormat') !== 'decimal') return null;
  const list = (query.get('regions') || '').split(',');
  if (list.length > 10 || !list.every(area => regions.test(area))) return null;
  return BASE + match[1] + '/odds/?' + new URLSearchParams({
    markets: 'h2h', regions: [...new Set(list)].join(','), oddsFormat: 'decimal'
  });
}

async function request(url, key, send = fetch) {
  const target = endpoint(url);
  if (!target || typeof key !== 'string' || !/^[\x21-\x7e]{1,256}$/.test(key)) {
    throw new Error('Invalid odds request.');
  }
  try {
    const response = await send(target, {
      method: 'GET', headers: { 'x-api-key': key }, redirect: 'error',
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(18000)
    });
    const credit = response.headers.get('x-requests-remaining');
    const remaining = credit && Number.isFinite(Number(credit)) ? Number(credit) : null;
    const result = { ok: response.ok, status: response.status, remaining, data: null };
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_RESPONSE) {
      await response.body?.cancel();
      if (!response.ok) return result;
      throw new Error();
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_RESPONSE) throw new Error();
      chunks.push(chunk);
    }
    const rows = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!Array.isArray(rows)) throw new Error();
    result.data = rows;
    return result;
  } catch {
    // Underlying network errors may contain sensitive request metadata.
    throw new Error('Could not retrieve odds.');
  }
}

module.exports = { endpoint, request };
