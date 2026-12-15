// Pregame moneylines from The Odds API v4.
(() => {
  'use strict';

  const base = 'https://api.the-odds-api.com/v4/sports/';
  const mmaKey = 'mma_mixed_martial_arts';
  const keyPattern = /^[a-z0-9][a-z0-9_]{0,119}$/i;
  const labels = {
    americanfootball: 'American Football', aussierules: 'Aussie Rules',
    icehockey: 'Ice Hockey', mma: 'Mixed Martial Arts', rugbyleague: 'Rugby League',
    rugbyunion: 'Rugby Union', tabletennis: 'Table Tennis'
  };
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const list = value => Array.isArray(value) ? value : [];
  const label = key => {
    const [sport] = key.split('_');
    return Object.hasOwn(labels, sport) ? labels[sport] : sport[0].toUpperCase() + sport.slice(1);
  };

  // Infer the format for a complete market, never for one long-priced outcome.
  function asDecimal(values, format) {
    if (!values.every(Number.isFinite)) return null;
    const american = format === 'american' ||
      (format === 'auto' && values.every(x => Math.abs(x) >= 100));
    if (!american) return values.every(x => x > 1 && x <= 100000) ? values : null;
    if (!values.every(x => Math.abs(x) >= 100 && Math.abs(x) <= 10000000)) return null;
    return values.map(x => x < 0 ? 1 - 100 / x : 1 + x / 100);
  }

  function time(value) {
    if (typeof value === 'number') return new Date(value * 1000).getTime();
    return Date.parse(clean(value));
  }

  // Match complete fighter names only. Reject collisions after normalization
  // rather than assigning a quote by position, initials or surname.
  const fighterName = value => clean(value).toLowerCase().normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑–]/g, '-');

  function marketPrices(market, home, away, format, mma) {
    const selections = list(market?.outcomes);
    if (selections.length !== 2 && selections.length !== 3) return;
    const normalize = mma ? fighterName : clean;
    const byName = new Map(selections.map(o => [normalize(o?.name), o?.price]));
    const order = selections.length === 3 ? [home, away, 'Draw'] : [home, away];
    const names = order.map(normalize);
    if (mma && (byName.size !== names.length || new Set(names).size !== names.length ||
        names.slice(0, 2).some(n => !n || n === 'draw'))) return;
    return asDecimal(names.map(n => byName.get(n)), format);
  }

  function moneyline(book, home, away, format, minUpdate, mma) {
    const key = clean(book?.key);
    const name = clean(book?.title) || key;
    if (!name || name.length > 100 || Object.hasOwn(Object.prototype, name)) return {state: 'incomplete'};
    if (/^(?:betfair_ex_|matchbook$|smarkets$|polymarket|kalshi$|novig$|betopenly$|prophetx$|limitless$)/.test(key)) {
      return {state: 'unsupported'};
    }
    const markets = list(book?.markets).filter(m => m?.key === 'h2h');
    if (!markets.length && list(book?.markets).length) return {state: 'unsupported'};
    let fallback = {state: 'incomplete'};
    for (const market of mma ? markets : markets.slice(0, 1)) {
      const prices = marketPrices(market, home, away, format, mma);
      if (!prices) continue;
      const updated = time(market.last_update ?? book.last_update);
      if (minUpdate && ((Number.isFinite(updated) && (updated < minUpdate || updated > Date.now())) ||
          ((market.last_update ?? book.last_update) != null && !Number.isFinite(updated)))) {
        if (!fallback.prices) fallback.state = 'stale';
        continue;
      }
      const quote = {name, prices, key: key || name, updated};
      if (prices.length === 2) return quote;
      fallback = quote;
    }
    return fallback;
  }

  function parse(raw, { oddsFormat = 'auto', upcomingOnly = false } = {}) {
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw.replace(/^\uFEFF/, '')); }
      catch { throw new Error('Choose a valid JSON file exported from The Odds API.'); }
    }
    const rows = raw?.data ?? raw;
    if (!Array.isArray(rows)) throw new Error('Expected an event array from The Odds API or its historical data envelope.');
    if (!['auto', 'decimal', 'american'].includes(oddsFormat)) throw new Error('Choose American or decimal odds.');
    return parseRows(rows, oddsFormat, upcomingOnly);
  }

  function parseRows(rows, oddsFormat, upcomingOnly, coverage) {
    const now = Date.now();
    const events = [];
    const ids = new Set();
    const bookIds = new Map();
    for (const row of rows) {
      const id = clean(row?.id);
      const sportKey = clean(row?.sport_key);
      const mma = /^(?:mma|ufc)(?:_|$)/i.test(sportKey);
      const home = clean(row?.home_team), away = clean(row?.away_team);
      const start = time(row?.commence_time);
      if (!home || !away || home === away || home === 'Draw' || away === 'Draw' ||
          !Number.isFinite(start) || (upcomingOnly && (start <= now || row.completed || row.live || row.inPlay ||
            row.in_play || row.started || row.canceled || row.cancelled || row.postponed || row.final || row.status?.type?.completed ||
            /^(?:status_)?(in|live|in[_ -]?progress|post|final|completed?|cancelled|canceled|postponed)$/i.test(row.status?.type?.state??row.status)))) continue;
      // Keep coverage separate from the board. A missing or rejected quote
      // must never produce a selectable event or an estimated price.
      let entry;
      if (mma && coverage && !coverage.failed) {
        entry = {start: new Date(start).toISOString(), outcomes: [home, away], state: 'incomplete'};
        coverage.rows.push(entry);
      }
      if (!id || ids.has(id) || !keyPattern.test(sportKey)) continue;

      const offers = list(row.bookmakers)
        .map(b => moneyline(b, home, away, oddsFormat, upcomingOnly ? now - 6 * 3600000 : 0, mma));
      const quotes = offers.filter(q => q.prices);
      if (!quotes.length) {
        if (entry && offers.some(q => q.state === 'stale')) entry.state = 'stale';
        else if (entry && offers.length && offers.every(q => q.state === 'unsupported')) entry.state = 'unsupported';
        continue;
      }
      // Prefer two-way MMA moneylines when available. Never combine them
      // with three-way quotes, which have different draw settlement rules.
      const draw = mma ? !quotes.some(q => q.prices.length === 2) :
        sportKey.startsWith('soccer_') || quotes.some(q => q.prices.length === 3);
      const outcomes = draw ? [home, away, 'Draw'] : [home, away];
      const odds = {};
      let oldest=Infinity;
      for (const { name, prices, key, updated } of quotes) {
        if (prices.length !== outcomes.length) continue;
        if (!bookIds.has(name)) bookIds.set(name, key);
        const uniqueName = bookIds.get(name) === key ? name : name + ' (' + key + ')';
        if (!Object.hasOwn(odds, uniqueName)) {
          odds[uniqueName] = prices;
          if(Number.isFinite(updated))oldest=Math.min(oldest,updated);
        }
      }
      if (!Object.keys(odds).length) continue;
      if (entry) entry.state = 'priced';
      ids.add(id);
      events.push({
        id, sportKey, sport: label(sportKey), league: clean(row.sport_title) || sportKey.replaceAll('_', ' '),
        title: home + ' vs ' + away, start: new Date(start).toISOString(), outcomes, odds,
        ...(upcomingOnly&&Number.isFinite(oldest)?{priceTime:oldest}:{})
      });
    }
    return events.sort((a, b) => a.start.localeCompare(b.start));
  }

  // Do not put credentials in URLs, error messages, persistent state or logs.
  // Never follow redirects with the custom API key header.
  async function request(key, suffix = '') {
    if (!clean(key)) throw new Error('Enter your key for The Odds API.');
    const headers = { 'x-api-key': key.trim() };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let status, data, remaining;
    try {
      // Desktop uses a scoped native transport to avoid local-file CORS.
      const native = typeof globalThis.moonFetch === 'function';
      const response = native
        ? await globalThis.moonFetch(base + suffix, { headers })
        : await fetch(base + suffix, {
          headers, signal: controller.signal, credentials: 'omit',
          cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer'
        });
      status = response.status;
      if (response.ok) {
        const left = native ? response.remaining : response.headers.get('x-requests-remaining');
        remaining = left != null && left !== '' && Number.isFinite(Number(left)) ? Number(left) : null;
        data = native ? response.data : await response.json();
      }
    } catch {
      throw new Error(controller.signal.aborted
        ? 'The Odds API timed out. Try again later.'
        : 'Could not reach The Odds API. Check your connection or import a saved odds file.');
    } finally {
      clearTimeout(timeout);
    }
    if (status === 401 || status === 403) throw new Error('Check your API key, subscription and remaining credits.');
    if (status === 429) throw new Error('The Odds API rate limit was reached. Wait a moment before trying again.');
    if (!Array.isArray(data)) throw new Error('The Odds API could not return data (HTTP ' + status + ').');
    return { data, remaining };
  }

  async function catalog(key) {
    const { data } = await request(key);
    return data.filter(r => r?.active && !r.has_outrights && keyPattern.test(clean(r.key)))
      .map(r => ({ key: r.key, sport: clean(r.group) || label(r.key), league: clean(r.title) || r.key }))
      .sort((a, b) => a.sport.localeCompare(b.sport) || a.league.localeCompare(b.league));
  }

  async function live(key, leagueKeys, regions = ['us'], {signal} = {}) {
    const leagues = [...new Set(list(leagueKeys))];
    const areas = [...new Set(list(regions))];
    if (!leagues.length || leagues.length > 20 || !leagues.every(k => typeof k === 'string' && keyPattern.test(k))) {
      throw new Error('Choose between 1 and 20 leagues per refresh.');
    }
    if (!areas.length || !areas.every(r => /^(us2?|uk|au|ca|eu|de|fi|fr|se)$/.test(r))) {
      throw new Error('Choose at least one supported sportsbook region.');
    }
    const query = new URLSearchParams({ markets: 'h2h', regions: areas.join(','), oddsFormat: 'decimal' });
    const warnings = [], batches = [];
    let remaining = null;
    let cursor = 0;
    async function worker() {
      while (cursor < leagues.length && !signal?.aborted) {
        const index = cursor++;
        const league = leagues[index];
        try {
          const result = await request(key, league + '/odds/?' + query);
          batches[index] = result.data;
          if (result.remaining !== null) remaining = Math.min(remaining ?? Infinity, result.remaining);
        } catch (err) {
          warnings.push(league + ' — ' + err.message);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, leagues.length) }, worker));
    if (signal?.aborted) throw new Error('Odds request cancelled.');
    const mmaIndex = leagues.indexOf(mmaKey);
    const mmaCoverage = mmaIndex < 0 ? null : {rows: [], failed: !batches[mmaIndex]};
    if (!batches.length) {
      const error = new Error(warnings[0]);
      if (mmaCoverage) error.mmaCoverage = mmaCoverage;
      throw error;
    }
    const rows = batches.flat();
    const events = parseRows(rows, 'decimal', true, mmaCoverage);
    if (!events.length) warnings.push('No upcoming games with complete moneylines were available for these selections.');
    const result = { events, warnings, remaining };
    if (mmaCoverage) result.mmaCoverage = mmaCoverage;
    return result;
  }

  globalThis.MoonOdds = Object.freeze({ parse, catalog, live });
})();
