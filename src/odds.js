// Independent pregame moneylines from The Odds API v4, or a local practice slate.
(() => {
  'use strict';

  const base = 'https://api.the-odds-api.com/v4/sports/';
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

  function demo() {
    const games = [
      ['Mixed Martial Arts', 'UFC', 'Rafi Costa', 'Nico Bell', [3.40, 1.33], [3.25, 1.35], [3.30, 1.34]],
      ['American Football', 'NFL', 'Denver Foxes', 'Boston Steel', [2.85, 1.46], [2.98, 1.42], [2.90, 1.44]],
      ['Basketball', 'NBA', 'Seattle Arc', 'Miami Current', [2.55, 1.59], [2.60, 1.56], [2.70, 1.54]],
      ['Baseball', 'MLB', 'Brooklyn Owls', 'Chicago Rails', [2.25, 1.68], [2.32, 1.65], [2.30, 1.66]],
      ['Ice Hockey', 'NHL', 'Ottawa Pines', 'Detroit Forge', [2.72, 1.52], [2.55, 1.57], [2.60, 1.56]],
      ['Tennis', 'ATP', 'Alex Rios', 'Emil Vale', [3.60, 1.29], [3.78, 1.27], [3.48, 1.31]],
      ['Mixed Martial Arts', 'UFC', 'Dean Mercer', 'Otto Voss', [3.05, 1.39], [3.10, 1.38], [3.24, 1.36]],
      ['Mixed Martial Arts', 'UFC', 'Lea Marin', 'Isa Banks', [2.45, 1.62], [2.40, 1.64], [2.38, 1.66]],
      ['Soccer', 'EPL', 'Northbank FC', 'Oakfield Town', [2.15, 3.30, 3.50], [2.12, 3.50, 3.45], [2.22, 3.20, 3.40]],
      ['Basketball', 'NCAAB', 'Valley State', 'Pacific Tech', [1.24, 4.50], [1.23, 4.70], [1.26, 4.42]],
      ['Basketball', 'NCAAB', 'Lakeview College', 'Franklin U', [1.87, 2.01], [1.91, 1.99], [1.90, 2.02]],
      ['American Football', 'NCAAF', 'Hillcrest State', 'East Bay U', [2.45, 1.58], [2.51, 1.56], [2.38, 1.61]],
      ['American Football', 'NCAAF', 'Pine Tech', 'Southern Valley', [1.45, 2.89], [1.49, 2.82], [1.47, 2.88]],
      ['American Football', 'NFL', 'Portland Waves', 'Austin Riders', [1.80, 2.08], [1.83, 2.06], [1.76, 2.12]]
    ];
    const hour = 3600000;
    const start = Math.ceil(Date.now() / hour) * hour + hour;
    return games.map(([sport, league, a, b, Summit, Orbit, Harbor], i) => ({
      id: 'demo-' + (i + 1), sport, league, title: a + ' vs ' + b,
      start: new Date(start + i * hour).toISOString(),
      outcomes: Summit.length === 3 ? [a, b, 'Draw'] : [a, b],
      odds: { Summit, Orbit, Harbor }
    }));
  }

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

  function moneyline(book, home, away, format, minUpdate) {
    const key = clean(book?.key);
    const name = clean(book?.title) || key;
    if (!name || name.length > 100 || Object.hasOwn(Object.prototype, name) ||
        /^(?:betfair_ex_|matchbook$|smarkets$|polymarket|kalshi$|novig$|betopenly$|prophetx$|limitless$)/.test(key)) return;
    const market = list(book?.markets).find(m => m?.key === 'h2h');
    const selections = list(market?.outcomes);
    if (selections.length !== 2 && selections.length !== 3) return;
    const updated = time(market.last_update ?? book.last_update);
    if (minUpdate && Number.isFinite(updated) && updated < minUpdate) return;
    const byName = new Map(selections.map(o => [clean(o?.name), o?.price]));
    const order = selections.length === 3 ? [home, away, 'Draw'] : [home, away];
    const prices = asDecimal(order.map(n => byName.get(n)), format);
    if (prices) return { name, prices, key: key || name };
  }

  function parse(raw, { oddsFormat = 'auto', upcomingOnly = false } = {}) {
    if (typeof raw === 'string') {
      try { raw = JSON.parse(raw.replace(/^\uFEFF/, '')); }
      catch { throw new Error('Choose a valid JSON file exported from The Odds API.'); }
    }
    const rows = raw?.data ?? raw;
    if (!Array.isArray(rows)) throw new Error('Expected an event array from The Odds API or its historical data envelope.');
    if (!['auto', 'decimal', 'american'].includes(oddsFormat)) throw new Error('Choose American or decimal odds.');

    const now = Date.now();
    const events = [];
    const ids = new Set();
    const bookIds = new Map();
    for (const row of rows) {
      const id = clean(row?.id);
      const sportKey = clean(row?.sport_key);
      const home = clean(row?.home_team), away = clean(row?.away_team);
      const start = time(row?.commence_time);
      if (!id || ids.has(id) || !keyPattern.test(sportKey) ||
          !home || !away || home === away || home === 'Draw' || away === 'Draw' ||
          !Number.isFinite(start) || (upcomingOnly && (start <= now || row.completed))) continue;

      const quotes = list(row.bookmakers)
        .map(b => moneyline(b, home, away, oddsFormat, upcomingOnly ? now - 6 * 3600000 : 0))
        .filter(Boolean);
      // A soccer moneyline must include the draw. Elsewhere keep one market
      // definition per game and never combine 2-way and 3-way probabilities.
      const draw = sportKey.startsWith('soccer_') || quotes.some(q => q.prices.length === 3);
      const outcomes = draw ? [home, away, 'Draw'] : [home, away];
      const odds = {};
      for (const { name, prices, key } of quotes) {
        if (prices.length !== outcomes.length) continue;
        if (!bookIds.has(name)) bookIds.set(name, key);
        const uniqueName = bookIds.get(name) === key ? name : name + ' (' + key + ')';
        if (!Object.hasOwn(odds, uniqueName)) odds[uniqueName] = prices;
      }
      if (!Object.keys(odds).length) continue;
      ids.add(id);
      events.push({
        id, sport: label(sportKey), league: clean(row.sport_title) || sportKey.replaceAll('_', ' '),
        title: home + ' vs ' + away, start: new Date(start).toISOString(), outcomes, odds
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

  async function live(key, leagueKeys, regions = ['us']) {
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
      while (cursor < leagues.length) {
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
    if (!batches.length) throw new Error(warnings[0]);
    const rows = batches.flat();
    const events = parse(rows, { oddsFormat: 'decimal', upcomingOnly: true });
    if (!events.length) warnings.push('No upcoming games with complete moneylines were available for these selections.');
    return { events, warnings, remaining };
  }

  globalThis.MoonOdds = Object.freeze({ demo, parse, catalog, live });
})();
