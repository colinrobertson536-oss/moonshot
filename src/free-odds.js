// Free odds: pregame moneylines from ESPN's public scoreboards, the same feed
// Moonshot already reads for final scores. No key, no account, no credits.
// ESPN shows one sportsbook's line (DraftKings today), so every chance from
// this feed is that single book's price with its margin removed.
;(() => {
  'use strict';

  // sportKey (The Odds API style) → [ESPN path, sport, league, group]
  const leagues = Object.freeze({
    americanfootball_nfl: ['football/nfl', 'American Football', 'NFL'],
    americanfootball_ncaaf: ['football/college-football', 'American Football', 'NCAAF', '80'],
    basketball_nba: ['basketball/nba', 'Basketball', 'NBA'],
    basketball_ncaab: ['basketball/mens-college-basketball', 'Basketball', 'NCAAB', '50'],
    basketball_wncaab: ['basketball/womens-college-basketball', 'Basketball', 'NCAAW', '50'],
    basketball_wnba: ['basketball/wnba', 'Basketball', 'WNBA'],
    icehockey_nhl: ['hockey/nhl', 'Ice Hockey', 'NHL'],
    baseball_mlb: ['baseball/mlb', 'Baseball', 'MLB'],
    mma_mixed_martial_arts: ['mma/ufc', 'Mixed Martial Arts', 'UFC'],
    soccer_epl: ['soccer/eng.1', 'Soccer', 'EPL'],
    soccer_spain_la_liga: ['soccer/esp.1', 'Soccer', 'La Liga'],
    soccer_italy_serie_a: ['soccer/ita.1', 'Soccer', 'Serie A'],
    soccer_germany_bundesliga: ['soccer/ger.1', 'Soccer', 'Bundesliga'],
    soccer_france_ligue_one: ['soccer/fra.1', 'Soccer', 'Ligue 1'],
    soccer_usa_mls: ['soccer/usa.1', 'Soccer', 'MLS'],
    soccer_uefa_champs_league: ['soccer/uefa.champions', 'Soccer', 'Champions League']
  });

  // "+150" → 2.5, "-130" → 1.769…, "EVEN" → 2. Anything else is rejected.
  function decimal(text) {
    const s = String(text ?? '').trim().toUpperCase();
    if (s === 'EVEN' || s === 'EV') return 2;
    if (!/^[+-]?\d{3,6}$/.test(s)) return NaN;
    const n = Number(s);
    if (n >= 100) return 1 + n / 100;
    if (n <= -100) return 1 + 100 / -n;
    return NaN;
  }

  const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  // A pregame line is "close" until kickoff on ESPN; fall back to the opener.
  const price = side => decimal(side?.close?.odds ?? side?.current?.odds ?? side?.open?.odds);

  function parse(sportKey, raw, now = Date.now()) {
    const meta = leagues[sportKey];
    if (!meta || !Array.isArray(raw?.events)) return [];
    const [, sport, league] = meta, out = [];
    for (const event of raw.events) {
      for (const c of Array.isArray(event?.competitions) ? event.competitions : []) {
        const start = Date.parse(c?.date || event?.date);
        if (!(start > now) || c?.status?.type?.state && c.status.type.state !== 'pre') continue;
        const line = (Array.isArray(c.odds) ? c.odds : []).find(o => o?.moneyline);
        const teams = Array.isArray(c.competitors) ? c.competitors : [];
        const home = teams.find(t => t?.homeAway === 'home') || teams[0], away = teams.find(t => t?.homeAway === 'away') || teams[1];
        const name = t => clean(t?.team?.displayName || t?.athlete?.displayName || t?.athlete?.fullName);
        const a = name(home), b = name(away);
        if (!line || !a || !b || a === b) continue;
        const prices = [price(line.moneyline.home), price(line.moneyline.away)];
        const outcomes = [a, b];
        if (line.moneyline.draw) { prices.push(price(line.moneyline.draw)); outcomes.push('Draw'); }
        if (!prices.every(p => Number.isFinite(p) && p > 1 && p < 1001)) continue;
        const book = clean(line.provider?.name) || 'ESPN line';
        out.push({
          id:'espn-' + sportKey + '-' + clean(c.id || event.id), sportKey, sport, league,
          title:a + ' vs ' + b, start:new Date(start).toISOString(), outcomes, odds:{[book]:prices}, free:true
        });
      }
    }
    return out;
  }

  const day = ms => {
    const d = new Date(ms), two = n => String(n).padStart(2, '0');
    return d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate());
  };

  async function scoreboard(sportKey, date) {
    if (typeof globalThis.moonScores === 'function') return globalThis.moonScores(sportKey, date);
    const [path, , , group] = leagues[sportKey];
    const response = await fetch('https://site.api.espn.com/apis/site/v2/sports/' + path + '/scoreboard?dates=' + date +
      (group ? '&groups=' + group : '') + '&limit=500', {credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer'});
    if (!response.ok) throw new Error('Feed unavailable');
    return response.json();
  }

  // Today plus the next two local days, every league, six requests at a time.
  async function load({now = Date.now(), days = 3, fetcher = scoreboard, signal} = {}) {
    const jobs = [];
    for (const key of Object.keys(leagues)) for (let i = 0; i < days; i++) jobs.push([key, day(now + i * 86400000)]);
    const events = new Map(), failed = new Set(), working = new Set();
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        if (signal?.aborted) return;
        const [key, date] = jobs[next++];
        try {
          const raw = await fetcher(key, date);
          globalThis.MoonLogos?.learn(key, raw);
          for (const e of parse(key, raw, now)) events.set(e.id, e);
          working.add(key);
        } catch { failed.add(key); }
      }
    };
    await Promise.all(Array.from({length:6}, worker));
    const list = [...events.values()].sort((a, b) => a.start.localeCompare(b.start));
    const warnings = [];
    const down = [...failed].filter(k => !working.has(k)).map(k => leagues[k][2]);
    if (down.length) warnings.push('Free odds unavailable right now for ' + down.join(', ') + '.');
    return {events:list, warnings, book:list[0] ? Object.keys(list[0].odds)[0] : 'DraftKings'};
  }

  globalThis.MoonFreeOdds = Object.freeze({leagues, decimal, parse, load});
})();
