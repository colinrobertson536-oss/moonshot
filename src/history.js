// Replay one fixed-stake ticket per independent set of historical prices.
// The optimizer receives only the price snapshot, never the recorded winners.
(() => {
  'use strict';

  function run(raw, { stake, minChance, minLegs, maxLegs, mode, sameDay=false } = {}) {
    const slates = raw?.slates;
    if (!Array.isArray(slates) || slates.length < 1 || slates.length > 100) {
      throw new Error('History needs a slates array with 1 to 100 entries.');
    }
    if (!['chance', 'payout', 'value', 'near'].includes(mode)) throw new Error('Select a ranking mode.');
    const ids = new Set();
    let quotes = 0;
    const snapshots = slates.map((slate, position) => {
      const prefix = 'Slate ' + (position + 1) + ' — ';
      const odds = slate?.odds;
      const rows = odds?.data ?? odds;
      if (!Array.isArray(rows) || !rows.length || rows.length > 100) {
        throw new Error(prefix + 'provide odds for 1 to 100 events.');
      }
      for (const row of rows) {
        const id = typeof row?.id === 'string' ? row.id.trim() : '';
        if (!id || ids.has(id)) throw new Error(prefix + 'every event ID must be present and unique across the file.');
        ids.add(id);
        if (Array.isArray(row.bookmakers)) quotes += row.bookmakers.length;
        if (ids.size > 1000 || quotes > 10000) {
          throw new Error('Split history into files with up to 1,000 events and 10,000 bookmaker entries each.');
        }
      }
      const events = globalThis.MoonOdds.parse(odds);
      if (events.length !== rows.length) {
        throw new Error(prefix + 'each event needs complete moneyline prices, teams, sport and start time.');
      }
      if (odds.timestamp != null) {
        const when = typeof odds.timestamp === 'number' ? odds.timestamp * 1000 : Date.parse(odds.timestamp);
        if (!Number.isFinite(when) || events.some(event => when >= Date.parse(event.start))) {
          throw new Error(prefix + 'use a historical snapshot timestamp before every event starts.');
        }
      }
      return { events, prefix, winners: slate.winners };
    });

    let played = 0, wins = 0, paid = 0, approximate = false;
    for (const { events, prefix, winners } of snapshots) {
      const ranking = globalThis.MoonEngine.search(events, { stake, minChance, minLegs, maxLegs, sameDay, nearGoal: mode==='near'?15000:null, limit: 1 });
      approximate ||= ranking.stats.approximate;
      const ticket = ranking[mode][0];
      if (!ticket) continue;
      const byId = new Map(events.map(event => [event.id, event]));
      let won = true;
      // Validate all selected outcomes, including legs after the first loss.
      for (const { id, index } of ticket.legs) {
        const choices = byId.get(id).outcomes;
        if (!winners || typeof winners !== 'object' || Array.isArray(winners) ||
          !Object.hasOwn(winners, id) || !choices.includes(winners[id])) {
          throw new Error(prefix + 'missing or invalid winner for event ' + id + '. Use the exact outcome name.');
        }
        if (choices[index] !== winners[id]) won = false;
      }
      played++;
      if (won) {
        wins++;
        paid += ticket.gross;
      }
    }
    const staked = stake * played;
    return {
      count: slates.length, played, wins, skipped: slates.length - played,
      net: paid - staked, staked, approximate
    };
  }

  globalThis.MoonHistory = Object.freeze({ run });
})();
