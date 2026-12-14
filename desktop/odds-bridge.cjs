'use strict';

// Never pass arbitrary renderer URLs, request options or headers to the network.
const BASE = 'https://api.the-odds-api.com/v4/sports/';
const ROOM = 'https://moonshot-rooms-536.elephantfoot123.chatgpt.site/room';
const MAX_RESPONSE = 12 * 1024 * 1024;
const MAX_ROOM_RESPONSE = 5 * 1024 * 1024;
const regions = /^(us2?|uk|au|ca|eu|de|fi|fr|se)$/;
const validKey = key => typeof key === 'string' && /^[\x21-\x7e]{1,256}$/.test(key);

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

async function readJson(response, limit) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error();
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function request(url, key, send = fetch) {
  const target = endpoint(url);
  if (!target || !validKey(key)) throw new Error('Invalid odds request.');
  try {
    const response = await send(target, {
      method: 'GET', headers: { 'x-api-key': key }, redirect: 'error',
      cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(18000)
    });
    const credit = response.headers.get('x-requests-remaining');
    const remaining = credit && Number.isFinite(Number(credit)) ? Number(credit) : null;
    const result = { ok: response.ok, status: response.status, remaining, data: null };
    if (!response.ok) {
      await response.body?.cancel();
      return result;
    }
    const rows = await readJson(response, MAX_RESPONSE);
    if (!Array.isArray(rows)) throw new Error();
    result.data = rows;
    return result;
  } catch {
    // Underlying network errors may contain sensitive request metadata.
    throw new Error('Could not retrieve odds.');
  }
}

function roomBody(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const hasOnly = keys => Object.keys(payload).length === keys.length &&
    keys.every(key => Object.hasOwn(payload, key));
  const validCode = typeof payload.code === 'string' && /^MS2-[a-f0-9]{32}$/.test(payload.code);
  const list = (values, max, rule) => Array.isArray(values) && values.length >= 1 &&
    values.length <= max && [...values].every(v => typeof v === 'string' && rule.test(v));
  const { action } = payload;
  switch (action) {
    case 'demo':
      if (!hasOnly(['action'])) return null;
      break;
    case 'read':
      if (!hasOnly(['action', 'code']) || !validCode) return null;
      break;
    case 'revoke':
      if (!hasOnly(['action', 'code', 'admin']) || !validCode ||
          typeof payload.admin !== 'string' || !/^ADM-[a-f0-9]{32}$/.test(payload.admin)) return null;
      break;
    case 'create':
      if (!hasOnly(['action', 'apiKey', 'leagues', 'regions']) || !validKey(payload.apiKey) ||
          !list(payload.leagues, 20, /^[a-z0-9_]{1,120}$/i) || !list(payload.regions, 10, regions)) return null;
      break;
    default: return null;
  }
  const body = JSON.stringify(payload);
  return Buffer.byteLength(body, 'utf8') <= 4096 ? body : null;
}

async function roomRequest(payload, send = fetch) {
  const body = roomBody(payload);
  if (!body) throw new Error('Invalid room request.');
  try {
    const response = await send(ROOM, {
      method: 'POST', body, headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(45000)
    });
    // The service returns JSON for both successful and failed operations.
    const result = await readJson(response, MAX_ROOM_RESPONSE);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new Error('Could not reach the room service.');
  }
}

module.exports = { endpoint, request, roomRequest };
