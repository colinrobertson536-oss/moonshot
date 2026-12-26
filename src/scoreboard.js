// Public scoreboard IDs differ from odds IDs. Match the entire pair in the
// right league and time window, including unfinished games in ambiguity checks.
;(() => {
  'use strict';
  const sports = Object.freeze({
    americanfootball_nfl: 'football/nfl',
    americanfootball_ncaaf: 'football/college-football',
    basketball_ncaab: 'basketball/mens-college-basketball',
    basketball_wncaab: 'basketball/womens-college-basketball',
    mma_mixed_martial_arts: 'mma/ufc',
    basketball_nba: 'basketball/nba',
    basketball_wnba: 'basketball/wnba',
    icehockey_nhl: 'hockey/nhl',
    baseball_mlb: 'baseball/mlb'
  });
  const ufc = 'mma_mixed_martial_arts';
  const list = x => Array.isArray(x) ? x : [];
  const time = x => typeof x === 'string' && /(?:Z|[+-]\d\d:\d\d)$/i.test(x) ? Date.parse(x) : NaN;
  const points = x => /^(?:0|[1-9]\d{0,2})$/.test(typeof x === 'string' || typeof x === 'number' ? x : '') ? +x : null;
  function name(input, sportKey) {
    if (typeof input !== 'string') return '';
    const text = input.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i')
      .replace(/[.'’‘ʼʻ]/g, '').replace(/[\s\p{Pd}]+/gu, ' ').trim();
    if (sportKey === ufc) return text === 'carlos diego ferreira' ? 'diego ferreira' : text;
    if (/^(?:basketball_w?ncaab|americanfootball_ncaaf)$/.test(sportKey)) {
      if (/^(?:tenn|tennessee|ut) martin skyhawks$/.test(text)) return 'ut martin skyhawks';
      if (/^nicholls (?:st|state) colonels$/.test(text)) return 'nicholls colonels';
      if (/^mcneese (?:st|state) cowboys$/.test(text)) return 'mcneese cowboys';
      if (/^sam houston (?:st|state) bearkats$/.test(text)) return 'sam houston bearkats';
      if (/^grambling (?:st|state) tigers$/.test(text)) return 'grambling tigers';
      if (/^appalachian (?:st|state) mountaineers$/.test(text)) return 'app st mountaineers';
      if (/^(?:connecticut|uconn) huskies$/.test(text)) return 'uconn huskies';
      if (/^(?:mississippi|ole miss) rebels$/.test(text)) return 'ole miss rebels';
    }
    return text.replace(/\bstate\b/g, 'st').replace(/^saint /, 'st ').replace(/^los angeles /, 'la ');
  }

  function parse(sportKey, raw) {
    if (!Object.hasOwn(sports, sportKey)) return [];
    const slug = sports[sportKey].split('/')[1];
    if (raw?.leagues && (raw.leagues.length !== 1 || raw.leagues[0]?.slug !== slug)) return [];
    const events = [];
    for (const card of list(raw?.events)) {
      // In UFC each competition is a bout with its own status and winner.
      for (const c of list(card?.competitions)) {
        const ms = time(c?.date ?? c?.startDate ?? card.date);
        const eventId = String(c?.id ?? '');
        if (!Number.isFinite(ms) || !/^[a-zA-Z0-9_-]{1,64}$/.test(eventId) || list(c.competitors).length !== 2) continue;
        const names = c.competitors.map(side => {
          const source = sportKey === ufc ? side?.athlete : side?.team;
          return name(source?.displayName || source?.fullName, sportKey);
        });
        if (!names[0] || !names[1] || names[0] === names[1]) continue;
        const type = c.status?.type;
        const final = type?.state === 'post' && type.completed === true && type.name === 'STATUS_FINAL';
        const scores = c.competitors.map(side => points(side.score));
        const winners = c.competitors.map(side => typeof side.winner === 'boolean' ? side.winner : null);
        // state and detail feed live scores ("in" with a clock such as "Q3 4:12").
        const state = typeof type?.state === 'string' ? type.state : '';
        const detail = String(type?.shortDetail || type?.detail || '').slice(0, 40);
        events.push({sportKey, eventId, start: new Date(ms).toISOString(), names, final, scores, winners, state, detail});
      }
    }
    return events;
  }

  function match(leg, events) {
    const located = locate(leg, events);
    if (!located) return null;
    const {found, a, outcomes, index, sportKey} = located;
    return grade(found, a, outcomes, index, sportKey);
  }

  // The score of a game in progress for this pick, or null.
  function live(leg, events) {
    const located = locate(leg, events);
    const found = located?.found;
    if (!found || found.final || found.state !== 'in' || found.scores.includes(null)) return null;
    const {a, outcomes} = located, first = found.names.indexOf(a);
    if (leg.sportKey === ufc) return {score:'In progress', detail:found.detail};
    return {score:outcomes[0] + ' ' + found.scores[first] + '–' + found.scores[1 - first] + ' ' + outcomes[1], detail:found.detail,
      leading:found.scores[first] === found.scores[1 - first] ? null : (found.scores[first] > found.scores[1 - first]) === (leg.index === 0)};
  }

  function locate(leg, events) {
    const {sportKey, outcomes, index, start} = leg ?? {};
    if (!Object.hasOwn(sports, sportKey) || ![2, 3].includes(list(outcomes).length) ||
        !Number.isInteger(index) || index < 0 || index >= outcomes.length ||
        (outcomes.length === 3 && outcomes[2] !== 'Draw')) return null;
    const a = name(outcomes[0], sportKey), b = name(outcomes[1], sportKey);
    if (!a || !b || a === b) return null;
    // Older tickets lack timestamps. The caller must first filter the feed
    // to a single date explicitly confirmed by the user for that selection.
    const datedByUser = leg.legacy === true && start === null;
    const ms = time(start);
    if (!datedByUser && !Number.isFinite(ms)) return null;
    // UFC reports a session time, while odds can list each bout separately.
    // A short baseball window avoids picking a different doubleheader game.
    const minutes = sportKey === ufc ? 540 : sportKey === 'baseball_mlb' ? 45 : 120;
    let found;
    for (const e of list(events)) {
      if (e?.sportKey !== sportKey || !Number.isFinite(time(e.start)) ||
          (!datedByUser && Math.abs(time(e.start) - ms) > minutes * 60000)) continue;
      if (!(e.names[0] === a && e.names[1] === b || e.names[0] === b && e.names[1] === a)) continue;
      if (found && JSON.stringify(found) !== JSON.stringify(e)) return null;
      found = e;
    }
    return found ? {found, a, b, outcomes, index, sportKey} : null;
  }

  function grade(found, a, outcomes, index, sportKey) {
    if (!found?.final) return null;
    const {eventId, winners, scores} = found;
    const review = score => ({status: 'Review', score, eventId});
    const winner = winners.indexOf(true);
    const first = found.names.indexOf(a);
    let score;
    if (sportKey === ufc) {
      if (winner < 0 || winners[1 - winner] !== false) return review('No confirmed outright winner');
      score = outcomes[first === winner ? 0 : 1] + ' won';
    } else {
      if (outcomes.length === 3) return review('Check regulation result');
      if (scores.includes(null)) return review('Missing final score');
      score = outcomes[0] + ' ' + scores[first] + '–' + scores[1 - first] + ' ' + outcomes[1];
      if (scores[0] === scores[1]) return review(score + ' · Tie');
      if (winner < 0 || winners[1 - winner] !== false || scores[winner] < scores[1 - winner]) {
        return review('Check final score and winner');
      }
    }
    return {status: found.names[winner] === name(outcomes[index], sportKey) ? 'Won' : 'Lost', score, eventId};
  }

  // A suggestion only. The user confirms dates before older tickets are graded.
  function boardDate(leg, games) {
    if (!leg?.legacy || !Object.hasOwn(sports,leg.sportKey)) return null;
    const pair = names => JSON.stringify(names.slice(0,2).map(s=>name(s,leg.sportKey)).sort());
    const wanted = pair(leg.outcomes);
    const matches = games.filter(g=>MoonTicketLegs.sportKey(g)===leg.sportKey && pair(g.outcomes)===wanted);
    return matches.length===1 ? matches[0].start : null;
  }
  globalThis.MoonScoreboard = Object.freeze({sports, name, parse, match, live, boardDate});
})();
