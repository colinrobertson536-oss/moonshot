// Save the exact selected outcome independently of the display text and prices.
;(() => {
  'use strict';

  // Old room snapshots have only the league title. Broad board groups can
  // combine different leagues, so never use a group to override a title.
  const leagues = new Map();
  function league(key, ...names) {
    for (const name of [key, key.replaceAll('_', ' '), ...names]) leagues.set(name, key);
  }
  league('americanfootball_nfl', 'nfl');
  league('americanfootball_ncaaf', 'ncaaf', 'cfb', 'college football');
  league('basketball_ncaab', 'ncaab', 'ncaamb', 'college basketball');
  league('basketball_wncaab', 'wncaab', 'ncaawb', 'college basketball (w)');
  league('mma_mixed_martial_arts', 'mma', 'ufc', 'ufc / mma', 'mixed martial arts');
  league('basketball_nba', 'nba');
  league('basketball_wnba', 'wnba');
  league('icehockey_nhl', 'nhl');
  league('baseball_mlb', 'mlb');

  function sportKey(event) {
    const key = event?.sportKey;
    if (key != null) {
      return typeof key === 'string' && /^[a-z0-9][a-z0-9_]{0,119}$/i.test(key) &&
        !Object.hasOwn(Object.prototype, key) ? key : null;
    }
    const label = event?.league || event?.group;
    return typeof label === 'string' ? leagues.get(label.trim().toLowerCase()) ?? null : null;
  }

  function validSides(names) {
    return names.length === 2 && Array.from(names).every(name => typeof name === 'string' && name &&
      name.trim() === name && !/^draw$/i.test(name)) &&
      names[0].toLowerCase() !== names[1].toLowerCase();
  }

  function fromEvent(event, index) {
    const key = sportKey(event);
    if (!key) return null;
    const {id, start, outcomes} = event;
    if (typeof id !== 'string' || !id.trim() ||
        typeof start !== 'string' || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(start) || !Number.isFinite(Date.parse(start)) ||
        !Array.isArray(outcomes) || ![2, 3].includes(outcomes.length) ||
        !validSides(outcomes.slice(0, 2)) || (outcomes.length === 3 && outcomes[2] !== 'Draw') ||
        !Number.isInteger(index) || index < 0 || index >= outcomes.length) return null;
    return {sportKey:key, id, start, outcomes:outcomes.slice(), index};
  }

  // Versions through 1.3.4 stored only "League · Pick (Side A vs Side B)
  // price · label". A legacy match is a candidate for review, never a
  // scheduled game. The ticket creation time is not its kickoff time.
  function readPick(text) {
    if (typeof text !== 'string' || text.length > 1024 || /[\r\n]/.test(text)) return null;
    const [league, selection, label, ...rest] = text.split(' · ');
    const key = sportKey({league});
    if (!key || !selection || rest.length ||
        (label !== undefined && !['Favorite','Co-favorite','Even matchup','Underdog','Draw'].includes(label))) return null;
    const end = selection.lastIndexOf(') ');
    if (end < 0 || !/^(?:[+−-](?:\d+|\d{1,3}(?:,\d{3})+)|\d+\.\d\d)$/.test(selection.slice(end + 2))) return null;
    const pair = selection.slice(0, end);
    let result = null;
    // Names may include parentheses, e.g. a college's state. Require one
    // unambiguous split where the full selected name repeats in the matchup.
    for (let pos = pair.indexOf(' ('); pos !== -1; pos = pair.indexOf(' (', pos + 2)) {
      const chosen = pair.slice(0, pos);
      const sides = pair.slice(pos + 2).split(' vs ');
      if (!validSides(sides) || chosen.includes(' vs ') ||
          !sides.every(name => !/[()]/.test(name.replace(/\([^()]+\)/g, '')))) continue;
      if (label === 'Draw' && chosen !== 'Draw') continue;
      if (chosen === 'Draw') sides.push('Draw');
      const index = sides.indexOf(chosen);
      if (index === -1) continue;
      if (result) return null;
      result = {sportKey:key, id:'', start:null, outcomes:sides, index, legacy:true};
    }
    return result;
  }

  function legacy(record) {
    if (!Array.isArray(record?.picks) || record.picks.length > 12) return [];
    if (record.source != null && !['Live odds','Room odds','Hosted odds'].includes(record.source)) {
      return record.picks.map(() => null);
    }
    const legs = record.picks.map(readPick);
    const keys = legs.map(leg => leg && JSON.stringify([leg.sportKey, leg.outcomes.slice(0, 2).sort()]));
    return legs.map((leg, i) => keys.indexOf(keys[i]) === keys.lastIndexOf(keys[i]) ? leg : null);
  }

  // Picks and saved games are paired by position. Tickets from the Tonight and
  // Max payout screens before 2026-12-26 saved them in different orders, so
  // put each game back under the pick that names it. Unchanged unless every
  // pick names exactly one saved game.
  function align(record) {
    const {picks, legs} = record ?? {};
    if (!Array.isArray(picks) || !Array.isArray(legs) || picks.length !== legs.length || picks.length < 2) return record;
    const wanted = picks.map(readPick);
    if (wanted.some(w => !w)) return record;
    const same = (leg, w) => !!leg && !leg.legacy && leg.sportKey === w.sportKey && Array.isArray(leg.outcomes) &&
      leg.outcomes[leg.index] === w.outcomes[w.index] &&
      leg.outcomes.slice(0, 2).sort().join('|') === w.outcomes.slice(0, 2).sort().join('|');
    const order = wanted.map(w => legs.filter(leg => same(leg, w)));
    if (order.some(m => m.length !== 1) || new Set(order.map(m => m[0])).size !== legs.length) return record;
    if (order.every((m, i) => m[0] === legs[i])) return record;
    return {...record, legs:order.map(m => m[0])};
  }

  globalThis.MoonTicketLegs = Object.freeze({fromEvent, legacy, sportKey, align});
})();
